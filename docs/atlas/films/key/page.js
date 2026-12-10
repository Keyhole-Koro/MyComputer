// キーを打つ: typing x in the Editor, played from a recorded run.
//
// The figure is drawn for this flow alone: the screen as the emulator presented it, the OS and the Editor with
// the wall between them, and what the CPU did, instruction by instruction. The story (the steps and their words)
// is written by hand; every number, the order of things and the pictures of the screen come from the trace
// (docs/atlas/traces/ui-request.json and its frames), and the page checks that the trace still tells the story
// in this order. If it does not, it says so at the top instead of playing.
const D = JSON.parse(document.getElementById('film-data').textContent);
const T = D.trace, E = T.events;

const NS = 'http://www.w3.org/2000/svg';
function el(tag, attrs, parent, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
function h(tag, attrs, parent, text) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
const fmt = new Intl.NumberFormat('ja-JP');
const N = (n) => fmt.format(Math.round(n));
// How the page says a count of instructions: 940, 2.8 万, 24 万.
function man(n) {
  if (n < 10000) return N(n);
  const v = n / 10000;
  return `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10} 万`;
}
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ph = (f, a, b) => clamp01((f - a) / (b - a));
const ease = (u) => u * u * (3 - 2 * u);
const lerp = (a, b, k) => a + (b - a) * k;
const setCls = (e, c, on) => { if (e && e.classList.contains(c) !== on) e.classList.toggle(c, on); };
const setAttr = (e, a, v) => { v = String(v); if (e && e.getAttribute(a) !== v) e.setAttribute(a, v); };
const setText = (e, t) => { if (e && e.textContent !== t) e.textContent = t; };

// ---- who is who in the trace ----
const threadOf = (re) => { for (const [k, v] of Object.entries(T.threads)) if (re.test(v)) return Number(k); return null; };
const SVC = threadOf(/compositor\.run/), APP = threadOf(/^editor$/);
const IDLE = -1;

// ---- the moments the story stands on, found in order ----
function moments() {
  const out = {}, missing = [];
  let at = 0;
  const need = (name, test) => {
    for (let i = at; i < E.length; i++) if (test(E[i])) { out[name] = E[i].instr; out[name + '@'] = i; at = i; return; }
    missing.push(name);
  };
  const enter = (fn) => (e) => e.ev === 'enter' && e.fn === fn;
  const exit = (fn) => (e) => e.ev === 'exit' && e.fn === fn;
  const irq = (cause, service) => (e) => e.ev === 'irq' && (e.cause || []).includes(cause) && (!service || e.service === service);
  const to = (thread) => (e) => e.ev === 'switch' && e.thread === thread;
  const iret = (thread) => (e) => e.ev === 'iret' && e.thread === thread;
  const swap = (e) => e.ev === 'swap';
  need('keyIrq', irq('keyboard'));
  need('drainIn', enter('keyboard.drain_hw')); need('drainOut', exit('keyboard.drain_hw'));
  need('toSvc1', to(SVC));
  need('dispatchIn', enter('dom_widgets.dispatch_key_event'));
  need('insertIn', enter('dom_text_edit.input_insert')); need('insertOut', exit('dom_text_edit.input_insert'));
  need('changeIn', enter('dom.fire_change')); need('changeOut', exit('dom.fire_change'));
  need('caretIn', enter('dom_text_edit.report_caret')); need('caretOut', exit('dom_text_edit.report_caret'));
  need('dispatchOut', exit('dom_widgets.dispatch_key_event'));
  need('serve0In', enter('request_channel.serve')); need('serve0Out', exit('request_channel.serve'));
  need('paint1In', enter('dom_render.render_scene'));
  need('tick1', irq('timer'));
  need('toApp1', to(APP));
  need('poll1', irq('syscall', 'POLL'));
  need('editedIn', enter('Editor.edited')); need('editedOut', exit('Editor.edited'));
  need('sendTitle', enter('elements.send_text'));
  need('reqTitle', irq('syscall', 'REQUEST'));
  need('gwTitleIn', enter('request_gateway.request')); need('gwTitleOut', exit('request_gateway.request'));
  need('replyTitle', irq('syscall', 'REPLY'));
  need('toSvc2', to(SVC)); need('resume1', iret(SVC));
  need('paint1Out', exit('dom_render.render_scene'));
  need('swap0', swap);
  need('serveTitleIn', enter('request_channel.serve'));
  need('setTitleIn', enter('ui_protocol.set_text')); need('setTitleOut', exit('ui_protocol.set_text'));
  need('serveTitleOut', exit('request_channel.serve'));
  need('tick2', irq('timer'));
  need('toApp2', to(APP));
  need('sendTitleOut', exit('elements.send_text'));
  need('poll2', irq('syscall', 'POLL'));
  need('movedIn', enter('Editor.moved')); need('movedOut', exit('Editor.moved'));
  need('sendPos', enter('elements.send_text'));
  need('reqPos', irq('syscall', 'REQUEST'));
  need('gwPosIn', enter('request_gateway.request')); need('gwPosOut', exit('request_gateway.request'));
  need('replyPos', irq('syscall', 'REPLY'));
  need('toSvc3', to(SVC));
  need('servePosIn', enter('request_channel.serve'));
  need('setPosIn', enter('ui_protocol.set_text')); need('setPosOut', exit('ui_protocol.set_text'));
  need('servePosOut', exit('request_channel.serve'));
  need('tick3', irq('timer'));
  need('toApp3', to(APP));
  need('sendPosOut', exit('elements.send_text'));
  need('poll3', irq('syscall', 'POLL'));
  need('idle', enter('app_transport.idle'));
  need('toSvc4', to(SVC));
  need('serveQuietIn', enter('request_channel.serve')); need('serveQuietOut', exit('request_channel.serve'));
  need('paint2In', enter('dom_render.render_scene')); need('paint2Out', exit('dom_render.render_scene'));
  need('swap1', swap);
  need('toIdle', to(IDLE));
  out.end = E[E.length - 1].instr;
  if (SVC == null) missing.unshift('service task のスレッド');
  if (APP == null) missing.unshift('Editor のスレッド');
  return { M: out, missing };
}
const { M, missing } = moments();

// ---- who used the CPU, instruction by instruction ----
// A thread is in the kernel from an interrupt (or a syscall, for the Editor: OS_CALL) to its iret. A thread switched
// to carries on where it stopped: inside an interrupt or a syscall, which an iret ends, or in a call of its own (a
// kernel thread waiting), which simply returns. One switched out before the trace began is looked up ahead: if an
// iret of its own comes before its next interrupt, it is inside one now.
const WHO = {
  idle: { name: '何もしていない', k: 'k-idle' },
  irq: { name: '割り込み・切り替え', k: 'k-irq' },
  svc: { name: 'service task（OS）', k: 'k-svc' },
  call: { name: 'OS_CALL の中（Editor のために OS が）', k: 'k-call' },
  app: { name: 'Editor（アプリ）', k: 'k-app' },
};
function account() {
  const inKernel = new Map();
  const classify = (thread) => {
    const k = inKernel.get(thread);
    if (k === 'call') return thread === APP ? 'call' : 'irq';
    if (k) return 'irq';
    if (thread === IDLE) return 'idle';
    if (thread === APP) return 'app';
    return 'svc';
  };
  const ahead = (i, thread) => { for (let j = i + 1; j < E.length; j++) if (E[j].thread === thread && (E[j].ev === 'iret' || E[j].ev === 'irq')) return E[j].ev; return null; };
  const segs = [];
  let from = E[0].instr, cur = classify(E[0].thread);
  for (let i = 0; i < E.length; i++) {
    const e = E[i];
    if (e.ev === 'irq') inKernel.set(e.thread, (e.cause || []).includes('syscall') ? 'call' : 'irq');
    else if (e.ev === 'iret') inKernel.delete(e.thread);
    else if (e.ev === 'switch' && !inKernel.has(e.thread) && ahead(i, e.thread) === 'iret') inKernel.set(e.thread, e.thread === APP ? 'call' : 'irq');
    const who = classify(e.thread);
    if (who !== cur) { if (e.instr > from) segs.push({ a: from, b: e.instr, who: cur }); from = e.instr; cur = who; }
  }
  if (M.end > from) segs.push({ a: from, b: M.end, who: cur });
  return segs;
}
const SEGS = missing.length ? [] : account();
function whoAt(instr) {
  let lo = 0, hi = SEGS.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (SEGS[mid].a <= instr) lo = mid; else hi = mid - 1; }
  return SEGS[lo] ? SEGS[lo].who : 'idle';
}
// Instructions of one kind between a and b.
function spent(who, a, b) {
  let n = 0;
  for (const s of SEGS) if (s.who === who) n += Math.max(0, Math.min(b, s.b) - Math.max(a, s.a));
  return n;
}
const P1 = missing.length ? 1 : spent('svc', M.paint1In, M.paint1Out);
const P2 = missing.length ? 1 : spent('svc', M.paint2In, M.paint2Out);
const paintDone = (n, instr) => (n === 1 ? spent('svc', M.paint1In, Math.min(instr, M.paint1Out)) / P1 : spent('svc', M.paint2In, Math.min(instr, M.paint2Out)) / P2);

// What the lens labels: the spans of the watched functions this story is about.
const ACTS = missing.length ? [] : [
  ['drain_hw', M.drainIn, M.drainOut],
  ['x を入れる', M.insertIn, M.insertOut],
  ['CHANGE を積む', M.changeIn, M.changeOut],
  ['CARET を積む', M.caretIn, M.caretOut],
  ['描く（1 回目）', M.paint1In, M.tick1],
  ['描く（続き）', M.resume1, M.paint1Out],
  ['POLL', M.poll1, M.editedIn],
  ['edited', M.editedIn, M.editedOut],
  ['頼む（gateway が写す）', M.sendTitle, M.gwTitleOut],
  ['set_text：タイトル', M.setTitleIn, M.setTitleOut],
  ['moved', M.movedIn, M.movedOut],
  ['頼む', M.sendPos, M.gwPosOut],
  ['set_text：位置', M.setPosIn, M.setPosOut],
  ['描く（2 回目）', M.paint2In, M.paint2Out],
];

// ---- the story ----
const TITLE0 = T.run.before.title, TITLE1 = T.run.after.title;
const POS0 = T.run.before.position, POS1 = T.run.after.position;
const IDS = T.run.nodes || {};
const ID = (k) => (IDS[k] != null ? `#${IDS[k]}` : '');
const CH = T.run.typed;
const CODE = CH.charCodeAt(0).toString(16).toUpperCase();
const LC0 = (POS0.match(/(\d+).*?(\d+)/) || []).slice(1).join(', ');
const LC1 = (POS1.match(/(\d+).*?(\d+)/) || []).slice(1).join(', ');

function freshState() {
  return {
    instr: 0, frame: 0, mix: 0, flash: 0,
    kbd: null, keyq: [],
    dom: { title: TITLE0, text: '', label: POS0 }, hot: {}, dmg: { title: false, text: false, label: false },
    evq: [], reqq: [],
    app: { dirty: 'false', title: TITLE0, lc: LC0 }, appHot: {},
    line: null, appState: 'sleep',
    paint: null, chips: [], gate: { poll: false, req: null }, spot: null,
    pend: { text: false, title: false, label: false, taskbar: false },
  };
}
// A chip on its way from one place to another.
const chip = (S, id, text, kind, path, k) => { if (k > 0 && k < 1) S.chips.push({ id, text, kind, path, k: ease(k) }); };

// Each step: the instructions it covers (keyframes [f, instr], f from 0 to 1), its words, and what it does to the
// state at f. A step is done by f = 0.9 so that where it rests (0.94) shows it finished.
const STEPS = missing.length ? [] : [
  {
    focus: 'os', short: '打つ前', title: '打つ前', keys: [[0, 0], [1, 0]], lens: [0, M.toSvc1 * 1.15], w: 1.2,
    spot: ['dom', 'state'],
    text: () => `Editor の窓に ${CH} を打ちます。文字を持っているのは OS の DOM で、Editor の body はその欄を指す TextField です。CPU はすることがなく、止まって待っています。`,
    apply(S) { S.idle = true; },
  },
  {
    focus: 'os', short: '割り込み', title: 'キーボードが割り込む', keys: [[0, M.keyIrq], [1, M.drainIn]], lens: [0, M.toSvc1 * 1.15], w: 1.1,
    spot: ['kbd'],
    text: () => `${CH} のキーが CHAR 0x${CODE} としてキーボードの列に入り、KEYBOARD の割り込みが CPU を起こします。`,
    apply(S, f) { if (f > 0.15) S.kbd = CH; },
  },
  {
    focus: 'os', short: 'キーの列', title: 'カーネルのキーの列へ', keys: [[0, M.drainIn], [0.6, M.drainOut], [1, M.toSvc1]], lens: [0, M.toSvc1 * 1.15], w: 1.1,
    spot: ['kbd', 'keyq'],
    text: () => `割り込みの中で drain_hw が I/O レジスタから読み、カーネルのキーの列に移します（${N(M.drainOut - M.drainIn)} 命令）。割り込みの終わりに、service task に切り替わります。`,
    apply(S, f) {
      S.kbd = f < 0.55 ? CH : null;
      chip(S, 'key', CH, 'ink', ['kbd', 'keyq'], ph(f, 0.1, 0.55));
      if (f >= 0.55) S.keyq = [CH];
    },
  },
  {
    focus: 'os', short: `${CH} を DOM へ`, title: `${CH} が DOM に入る`, major: true, keys: [[0, M.toSvc1], [0.5, M.insertIn], [0.85, M.insertOut], [1, M.insertOut]], lens: [M.toSvc1 - 600, M.insertOut + 1800], w: 1.4,
    spot: ['keyq', 'dom'],
    text: () => `service task はキーの列から取り出し、フォーカスのある TextArea ${ID('text')} に ${CH} を入れます。${N(M.insertOut - M.insertIn)} 命令で、Editor は通りません。DOM は変わりましたが、画面はまだ前のままです。`,
    apply(S, f) {
      S.keyq = f < 0.15 ? [CH] : [];
      chip(S, 'key', CH, 'ink', ['keyq', 'domText'], ph(f, 0.15, 0.7));
      if (f >= 0.7) { S.dom.text = CH; S.hot.text = 1 - ph(f, 0.7, 1) * 0.5; S.dmg.text = true; S.pend.text = true; }
    },
  },
  {
    focus: 'os', short: '知らせる', title: 'Editor に知らせる', keys: [[0, M.insertOut], [0.15, M.changeIn], [0.5, M.changeOut], [0.55, M.caretIn], [0.9, M.caretOut], [1, M.dispatchOut]], lens: [M.toSvc1, M.dispatchOut + 3000], w: 1.4,
    spot: ['dom', 'evq', 'state'],
    text: () => `持ち主の Editor に CHANGE を、続けてカーソルの位置 CARET(${LC1}) を積んで、Editor を起こします（${man(M.changeOut - M.changeIn)} と ${man(M.caretOut - M.caretIn)} 命令）。起こされても CPU は service task が使っているので、Editor はまだ動けません。`,
    apply(S, f) {
      chip(S, 'change', 'CHANGE', 'svc', ['domText', 'evq0'], ph(f, 0.15, 0.48));
      if (f >= 0.48) S.evq = ['CHANGE'];
      if (f >= 0.5) S.appState = 'woken';
      chip(S, 'caret', `CARET ${LC1}`, 'svc', ['domText', 'evq1'], ph(f, 0.55, 0.88));
      if (f >= 0.88) S.evq = ['CHANGE', `CARET ${LC1}`];
    },
  },
  {
    focus: 'os', short: '描き始める', title: '変わった所を描き始める', keys: [[0, M.dispatchOut], [0.15, M.paint1In], [1, M.tick1]], lens: [M.dispatchOut - 10000, M.tick1 + 12000], w: 1.6,
    spot: ['paint', 'dom'],
    text: () => `答える要求はないので、DOM の変わった所（TextArea）を描き直します。描くのは重く、1 回目は全部で ${man(P1)} 命令かかります。`,
    apply(S, f) { if (f >= 0.15) S.paint = { n: 1 }; },
  },
  {
    focus: 'os', short: 'タイマー', title: 'タイマーが割り込み、Editor の番になる', keys: [[0, M.tick1], [1, M.toApp1]], lens: [M.paint1In, M.toApp1 + 20000], w: 1.4,
    spot: ['paint', 'state'],
    text: () => `${man(M.tick1 - M.paint1In)} 命令描いたところでタイマーが割り込み（エミュレータのタイマーは前の刻みから 20 万命令以上進むと入ります）、スケジューラは起こされて待っていた Editor に CPU を渡します。描きかけの ${CH} は、まだ画面にありません。`,
    apply(S, f) { S.paint = { n: 1, paused: true }; if (f >= 0.8) S.appState = 'run'; },
  },
  {
    focus: 'app', short: 'CHANGE', title: 'Editor が CHANGE を受け取る', keys: [[0, M.toApp1], [0.2, M.poll1], [0.55, M.editedIn], [0.9, M.editedOut], [1, M.editedOut]], lens: [M.toApp1 - 2000, M.gwTitleOut + 4000], w: 1.5,
    spot: ['evq', 'wall', 'code', 'state'],
    text: () => `Editor は OS_CALL(POLL) で CHANGE を受け取り、edited() を呼びます。dirty を true にして、タイトルを「${TITLE1}」に作り直します。${CH} そのものは受け取りません。`,
    apply(S, f) {
      S.paint = { n: 1, paused: true }; S.appState = 'run';
      S.gate.poll = f > 0.15 && f < 0.6;
      if (f >= 0.2) S.evq = [`CARET ${LC1}`];
      chip(S, 'change', 'CHANGE', 'svc', ['evq0', 'gatePoll', 'bendPoll', 'appNext'], ph(f, 0.2, 0.55));
      S.line = f < 0.55 ? 'next' : 'edited';
      if (f >= 0.75) { S.app.dirty = 'true'; S.app.title = TITLE1; S.appHot.dirty = S.appHot.title = 1; }
    },
  },
  {
    focus: 'app', short: '頼む', title: 'タイトルの * を頼む', keys: [[0, M.editedOut], [0.25, M.sendTitle], [0.4, M.reqTitle], [0.9, M.gwTitleOut], [1, M.gwTitleOut]], lens: [M.toApp1 - 2000, M.gwTitleOut + 4000], w: 1.6,
    spot: ['code', 'wall', 'reqq'],
    text: () => `窓のタイトルが変わったので、send_text が Request（SET_TEXT、窓 ${ID('window')}、"${TITLE1}"）を詰めて OS_CALL(REQUEST) で渡します。gateway が文字を OS 側に写して、要求の列に並べます（${man(M.gwTitleOut - M.gwTitleIn)} 命令）。`,
    apply(S, f) {
      S.paint = { n: 1, paused: true }; S.appState = 'run'; S.line = 'send';
      S.gate.req = f > 0.35 && f < 0.9 ? 'REQUEST' : null;
      chip(S, 'reqT', `SET_TEXT ${ID('window')}`, 'app', ['appSend', 'bendReq', 'gateReq', 'reqq0'], ph(f, 0.3, 0.88));
      if (f >= 0.88) S.reqq = [`SET_TEXT ${ID('window')}`];
    },
  },
  {
    focus: 'app', short: '返事待ち', title: '返事を待って眠る', keys: [[0, M.gwTitleOut], [0.4, M.replyTitle], [1, M.resume1]], lens: [M.toApp1 - 2000, M.resume1 + 8000], w: 1.1,
    spot: ['state', 'wall', 'paint'],
    text: () => `Editor は OS_CALL(REPLY) で返事を待ちます。まだ返事はないので眠り、CPU は service task に戻って、描きかけの続きから描きます。`,
    apply(S, f) {
      S.paint = { n: 1, paused: f < 0.8 }; S.line = f < 0.5 ? 'send' : null;
      S.gate.req = f > 0.3 && f < 0.6 ? 'REPLY' : null;
      S.appState = f < 0.6 ? 'run' : 'wait';
    },
  },
  {
    focus: 'os', short: `${CH} が画面に`, title: `${CH} が画面に出る`, major: true, keys: [[0, M.resume1], [0.75, M.paint1Out], [0.82, M.swap0], [1, M.swap0 + 100]], lens: [M.paint1In - 5000, M.swap0 + 10000], w: 1.8,
    spot: ['paint', 'dom'],
    text: () => `描き終えて swap します。ここで初めて ${CH} が画面に出ます（${N(M.swap0)} 命令目）。DOM に入ってから ${man(M.swap0 - M.insertOut)} 命令あとで、そのあいだに Editor はもう反応していました。`,
    apply(S, f) {
      S.appState = 'wait';
      if (f < 0.8) S.paint = { n: 1 };
      if (f >= 0.8) { S.frame = 1; S.mix = 1; S.flash = 1 - ph(f, 0.8, 1); S.dmg.text = false; S.pend.text = false; S.hot.text = 0; }
      else if (f >= 0.72) { S.paint = { n: 1 }; }
    },
  },
  {
    focus: 'os', short: 'タイトル', title: 'OS がタイトルを書き換える', keys: [[0, M.swap0 + 100], [0.2, M.serveTitleIn], [0.35, M.setTitleIn], [0.55, M.setTitleOut], [0.9, M.serveTitleOut], [1, M.serveTitleOut]], lens: [M.swap0 - 4000, M.serveTitleOut + 6000], w: 1.6,
    spot: ['reqq', 'dom', 'wall', 'state'],
    text: () => `次の回りで要求の列から Request を取り出し、窓 ${ID('window')} のタイトルを「${TITLE1}」に書き換えて、Editor に返事を送ります。要求に答えた回りでは描かずに、アプリが続けて頼むのを待ちます。`,
    apply(S, f) {
      S.frame = 1; S.appState = f < 0.7 ? 'wait' : 'woken';
      S.reqq = f < 0.2 ? [`SET_TEXT ${ID('window')}`] : [];
      chip(S, 'reqT', `SET_TEXT ${ID('window')}`, 'app', ['reqq0', 'domTitle'], ph(f, 0.2, 0.45));
      if (f >= 0.45) { S.dom.title = TITLE1; S.hot.title = 1; S.dmg.title = true; S.pend.title = S.pend.taskbar = true; }
      S.gate.req = f > 0.6 && f < 0.92 ? 'REPLY' : null;
      chip(S, 'reply', 'REPLY', 'svc', ['reqqOut', 'gateReq', 'bendReq', 'appSend'], ph(f, 0.58, 0.88));
    },
  },
  {
    focus: 'app', short: '位置', title: 'Editor が位置を頼む', keys: [[0, M.serveTitleOut], [0.12, M.toApp2], [0.25, M.poll2], [0.45, M.movedIn], [0.55, M.movedOut], [0.65, M.sendPos], [0.9, M.gwPosOut], [1, M.toSvc3]], lens: [M.serveTitleOut - 2000, M.toSvc3 + 4000], w: 2,
    spot: ['evq', 'wall', 'code', 'state', 'reqq'],
    text: () => `タイマーで Editor の番になり、返事を受け取ります。次の POLL で CARET(${LC1}) を受け取ると moved(${LC1}) が位置を覚え、欄の文字「${POS1}」が変わったので、これも SET_TEXT で頼みます。`,
    apply(S, f) {
      S.frame = 1; S.appState = f < 0.12 ? 'woken' : f < 0.95 ? 'run' : 'wait';
      S.gate.poll = f > 0.2 && f < 0.48;
      if (f >= 0.25) S.evq = [];
      chip(S, 'caret', `CARET ${LC1}`, 'svc', ['evq1', 'gatePoll', 'bendPoll', 'appNext'], ph(f, 0.25, 0.45));
      S.line = f < 0.12 ? null : f < 0.45 ? 'next' : f < 0.6 ? 'moved' : 'send';
      if (f >= 0.5) { S.app.lc = LC1; S.appHot.lc = 1; }
      S.gate.req = f > 0.62 && f < 0.92 ? 'REQUEST' : null;
      chip(S, 'reqP', `SET_TEXT ${ID('position')}`, 'app', ['appSend', 'bendReq', 'gateReq', 'reqq0'], ph(f, 0.62, 0.88));
      if (f >= 0.88) S.reqq = [`SET_TEXT ${ID('position')}`];
      if (f >= 0.95) S.line = null;
    },
  },
  {
    focus: 'os', short: '位置を書く', title: 'OS が位置を書き換える', keys: [[0, M.toSvc3], [0.2, M.servePosIn], [0.35, M.setPosIn], [0.55, M.setPosOut], [0.9, M.servePosOut], [1, M.servePosOut]], lens: [M.toSvc3 - 4000, M.servePosOut + 6000], w: 1.5,
    spot: ['reqq', 'dom', 'wall', 'state'],
    text: () => `service task が Label ${ID('position')} を「${POS1}」に書き換えて、返事を送ります。ここでも描くのは待ちます。`,
    apply(S, f) {
      S.frame = 1; S.appState = f < 0.7 ? 'wait' : 'woken';
      S.reqq = f < 0.2 ? [`SET_TEXT ${ID('position')}`] : [];
      chip(S, 'reqP', `SET_TEXT ${ID('position')}`, 'app', ['reqq0', 'domLabel'], ph(f, 0.2, 0.45));
      if (f >= 0.45) { S.dom.label = POS1; S.hot.label = 1; S.dmg.label = true; S.pend.label = true; }
      S.gate.req = f > 0.6 && f < 0.92 ? 'REPLY' : null;
      chip(S, 'reply', 'REPLY', 'svc', ['reqqOut', 'gateReq', 'bendReq', 'appSend'], ph(f, 0.58, 0.88));
    },
  },
  {
    focus: 'app', short: '眠る', title: 'Editor は眠る', keys: [[0, M.servePosOut], [0.2, M.toApp3], [0.5, M.poll3], [0.8, M.idle], [1, M.toSvc4]], lens: [M.servePosOut - 4000, M.toSvc4 + 4000], w: 1.2,
    spot: ['code', 'state', 'evq'],
    text: () => `Editor は返事を受け取り、もう一度 POLL しますが、イベントはもうありません。次の知らせまで眠ります。`,
    apply(S, f) {
      S.frame = 1; S.appState = f < 0.2 ? 'woken' : f < 0.85 ? 'run' : 'sleep';
      S.line = f < 0.2 ? null : f < 0.75 ? 'next' : f < 0.9 ? 'idle' : null;
      S.gate.poll = f > 0.45 && f < 0.7;
    },
  },
  {
    focus: 'os', short: '描く', title: '静かになったので描く', keys: [[0, M.toSvc4], [0.12, M.paint2In], [1, M.paint2Out]], lens: [M.toSvc4 - 20000, M.paint2Out + 20000], w: 2.2,
    spot: ['paint', 'dom'],
    text: () => `要求の来ない回りになったので、タイトルバー、タスクバーのボタン、位置の欄をまとめて描き直します。${man(P2)} 命令で、1 回目の ${Math.round(P2 / P1 * 10) / 10} 倍です。途中でタイマーが入りますが、ほかに走りたいものはありません。`,
    apply(S, f) { S.frame = 1; if (f >= 0.12) S.paint = { n: 2 }; },
  },
  {
    focus: 'os', short: '* が画面に', title: `「${TITLE1}」と「${POS1}」が画面に出る`, major: true, keys: [[0, M.paint2Out], [0.3, M.swap1], [0.85, M.end], [1, M.end]], lens: [M.paint2In, M.end], w: 1.6,
    spot: ['dom', 'state'],
    text: () => `swap で、タイトルとタスクバーに * が、下に「${POS1}」が出ます。キーから ${N(M.swap1)} 命令目でした。CPU はまた止まって待ちます。`,
    apply(S, f) {
      if (f >= 0.85) S.idle = true;
      S.frame = f < 0.3 ? 1 : 2; S.flash = f >= 0.3 ? 1 - ph(f, 0.3, 0.55) : 0;
      if (f < 0.3) S.paint = { n: 2 };
      if (f >= 0.3) { S.dmg = { title: false, text: false, label: false }; S.pend = { text: false, title: false, label: false, taskbar: false }; S.hot = {}; }
    },
  },
];

// The film's marks: each step's share of the scroll.
let at = 0;
const MARKS = STEPS.map((s, i) => { const m = { start: at, end: at + s.w, label: `${i + 1}. ${s.title}`, short: `${i + 1} ${s.short}`, major: !!s.major }; at += s.w; return m; });
const REST = 0.94;
const restAt = (m) => MARKS[m].start + REST * (MARKS[m].end - MARKS[m].start);

function instrAt(step, f) {
  const k = step.keys;
  for (let i = 1; i < k.length; i++) if (f <= k[i][0]) return lerp(k[i - 1][1], k[i][1], ph(f, k[i - 1][0], k[i][0]));
  return k[k.length - 1][1];
}
// What lasts only while a step plays; the rest (the DOM, the queues, the Editor's values, the screen) carries on.
function passing(S) { S.idle = false; S.paint = null; S.line = null; S.gate = { poll: false, req: null }; S.flash = 0; S.chips = []; S.hot = {}; S.appHot = {}; }
// The state at film time t: every step before done, this one at its f.
function stateAt(t) {
  const S = freshState();
  let m = 0;
  while (m < MARKS.length - 1 && MARKS[m + 1].start <= t) m++;
  for (let i = 0; i < m; i++) { passing(S); STEPS[i].apply(S, 1); }
  const f = clamp01((t - MARKS[m].start) / (MARKS[m].end - MARKS[m].start));
  passing(S);
  STEPS[m].apply(S, f);
  S.instr = instrAt(STEPS[m], f);
  S.mark = m; S.f = f;
  S.spot = STEPS[m].spot;
  // The lens eases from the last step's window to this one's.
  const prev = m > 0 ? STEPS[m - 1].lens : STEPS[0].lens;
  const k = ease(ph(f, 0, 0.35));
  S.lens = [lerp(prev[0], STEPS[m].lens[0], k), lerp(prev[1], STEPS[m].lens[1], k)];
  if (S.paint) S.paint.done = paintDone(S.paint.n, S.instr);
  S.who = S.idle ? 'idle' : whoAt(S.instr);
  return S;
}
// Roughly how wide a label is, in px at font-size px: CJK about a square, Latin a little over half.
const textWidth = (s, size) => [...s].reduce((w, c) => w + (c.charCodeAt(0) > 0x2e80 ? size : size * 0.6), 0);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ================================================================== drawing ==================================================================
const $ = (id) => document.getElementById(id);

// ---- the screen: the emulator's frames, cut to the bands that change ----
const SHOT = { window: T.run.pictures.parts.window, taskbar: T.run.pictures.parts.taskbar };
const FRAMES = ['before', '0', '1'];
// Bands of the window picture (its own pixels): the top (title bar, menu, the first line) and the status line.
const BANDS = [
  { id: 'top', part: 'window', x: 0, y: 0, w: 840, h: 236 },
  { id: 'status', part: 'window', x: 0, y: 922, w: 840, h: 66 },
  { id: 'taskbar', part: 'taskbar', x: 0, y: 0, w: 900, h: 80 },
];
const shot = { bands: [], pend: {} };
function buildShot() {
  const root = $('shot');
  root.replaceChildren();
  for (const b of BANDS) {
    if (b.id === 'status') h('div', { class: 'gap' }, root);
    const band = h('div', { class: 'band', 'data-band': b.id }, root);
    band.style.aspectRatio = `${b.w} / ${b.h}`;
    const layers = FRAMES.map((f) => {
      const d = h('div', { class: 'img' }, band);
      const src = D.frames[`${b.part}-${f}`];
      if (src) d.style.backgroundImage = `url("${src}")`;
      return d;
    });
    const flash = h('div', { class: 'flash' }, band);
    shot.bands.push({ ...b, el: band, layers, flash });
  }
  sizeShot();
}
function sizeShot() {
  for (const b of shot.bands) {
    const s = b.el.clientWidth / b.w;
    const size = b.part === 'window' ? [SHOT.window[2], SHOT.window[3]] : [SHOT.taskbar ? SHOT.taskbar[2] : 0, SHOT.taskbar ? SHOT.taskbar[3] : 0];
    for (const d of b.layers) { d.style.backgroundSize = `${size[0] * s}px ${size[1] * s}px`; d.style.backgroundPosition = `${-b.x * s}px ${-b.y * s}px`; }
    for (const p of Object.values(shot.pend)) if (p.band === b.id) placePend(p, s);
  }
}
function placePend(p, s) {
  const b = BANDS.find((x) => x.id === p.band);
  p.el.style.left = `${(p.box[0] - b.x) * s - 4}px`; p.el.style.top = `${(p.box[1] - b.y) * s - 4}px`;
  p.el.style.width = `${p.box[2] * s + 8}px`; p.el.style.height = `${p.box[3] * s + 8}px`;
}
// Where the pixels changed between two frames, found in the pictures themselves.
function loadImage(src) { return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; }); }
async function changedBoxes() {
  const pixels = async (name) => {
    const img = await loadImage(D.frames[name]);
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    return { w: img.width, h: img.height, d: g.getImageData(0, 0, img.width, img.height).data };
  };
  const diff = (a, b, y0 = 0, y1 = a.h) => {
    let x0 = Infinity, x1 = -1, t0 = Infinity, t1 = -1;
    for (let y = y0; y < y1; y++) for (let x = 0; x < a.w; x++) {
      const i = (y * a.w + x) * 4;
      if (a.d[i] !== b.d[i] || a.d[i + 1] !== b.d[i + 1] || a.d[i + 2] !== b.d[i + 2]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < t0) t0 = y; if (y > t1) t1 = y; }
    }
    return x1 < 0 ? null : [x0, t0, x1 - x0 + 1, t1 - t0 + 1];
  };
  try {
    const [w0, w1, w2] = await Promise.all(['window-before', 'window-0', 'window-1'].map(pixels));
    const boxes = { text: diff(w0, w1), title: diff(w1, w2, 0, 120), label: diff(w1, w2, 800, w1.h) };
    if (D.frames['taskbar-0']) { const [t1, t2] = await Promise.all(['taskbar-0', 'taskbar-1'].map(pixels)); boxes.taskbar = diff(t1, t2); }
    return boxes;
  } catch (e) { return {}; }
}
async function buildPend() {
  const boxes = await changedBoxes();
  const bandOf = { text: 'top', title: 'top', label: 'status', taskbar: 'taskbar' };
  for (const [k, box] of Object.entries(boxes)) {
    if (!box) continue;
    const band = shot.bands.find((b) => b.id === bandOf[k]);
    if (!band) continue;
    shot.pend[k] = { band: band.id, box, el: h('div', { class: 'pend' }, band.el) };
  }
  sizeShot();
  film.redraw();
}

// ---- the machine: the OS, the wall, the Editor ----
const W = 760, H = 340;
const P = {
  kbd: [100, 68], keyq: [159, 68], domTitle: [232, 136], domText: [150, 166], domLabel: [232, 196],
  evq0: [358, 138], evq1: [416, 138], gatePoll: [470, 140], bendPoll: [489, 140], appNext: [530, 200],
  appSend: [530, 272], bendReq: [489, 212], gateReq: [470, 212], reqq0: [386, 210], reqqOut: [326, 226],
};
const mach = {};
function buildMachine() {
  const svg = $('machine');
  svg.replaceChildren();
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  // the two sides and the wall
  mach.os = el('rect', { class: 'm-side', x: 0, y: 0, width: 452, height: H, rx: 8 }, svg);
  mach.ed = el('rect', { class: 'm-side', x: 488, y: 0, width: W - 488, height: H, rx: 8 }, svg);
  el('text', { class: 'm-head', x: 12, y: 16 }, svg, 'OS');
  el('text', { class: 'm-sub', x: 36, y: 16 }, svg, 'カーネルと service task');
  el('text', { class: 'm-head', x: 498, y: 16 }, svg, 'Editor');
  el('text', { class: 'm-sub', x: 548, y: 16 }, svg, 'アプリ');
  const badge = (x, w, text, k) => { const b = el('g', { class: `m-run ${k}` }, svg); el('rect', { x, y: 7, width: w, height: 18, rx: 9 }, b); el('text', { x: x + w / 2, y: 16.5, 'text-anchor': 'middle' }, b, text); return b; };
  mach.runIrq = badge(282, 64, '割り込み', 'k-irq');
  mach.runSvc = badge(352, 94, 'service task', 'k-svc');
  mach.runApp = badge(690, 60, '', 'k-app');
  mach.runAppR = mach.runApp.querySelector('rect'); mach.runAppT = mach.runApp.querySelector('text');
  const wall = el('g', { class: 'wall spot', 'data-spot': 'wall' }, svg);
  el('rect', { x: 458, y: 0, width: 24, height: H, rx: 4 }, wall);
  el('text', { x: 470, y: 14, 'text-anchor': 'middle' }, wall, '壁');
  mach.gatePoll = el('rect', { class: 'gate', x: 456, y: 128, width: 28, height: 24, rx: 5 }, wall);
  mach.gateReq = el('rect', { class: 'gate', x: 456, y: 200, width: 28, height: 24, rx: 5 }, wall);
  mach.gatePollT = el('text', { x: 470, y: 162, 'text-anchor': 'middle' }, wall, 'POLL');
  mach.gateReqT = el('text', { x: 470, y: 234, 'text-anchor': 'middle' }, wall, 'OS_CALL');
  // boxes
  const box = (spot, x, y, w, hgt, t, s) => {
    const b = el('g', { class: 'box spot', 'data-spot': spot }, svg);
    el('rect', { class: 'b', x, y, width: w, height: hgt, rx: 7 }, b);
    el('text', { class: 't', x: x + 10, y: y + 14 }, b, t);
    if (s) el('text', { class: 's', x: x + 20 + textWidth(t, 12.5), y: y + 14 }, b, s);
    return b;
  };
  const slot = (parent, x, y, w) => { const s = el('g', { class: 'slot' }, parent); el('rect', { x, y, width: w, height: 20, rx: 4 }, s); const t = el('text', { x: x + w / 2, y: y + 10.5, 'text-anchor': 'middle' }, s, ''); return { g: s, t }; };
  mach.kbd = box('kbd', 10, 32, 112, 52, 'キーボード');
  el('text', { class: 's', x: 20, y: 70 }, mach.kbd, 'エミュレータ');
  mach.kbdSlot = slot(mach.kbd, 86, 58, 28);
  mach.keyq = box('keyq', 132, 32, 128, 52, 'キーの列', 'カーネル');
  mach.keySlots = [0, 1, 2].map((i) => slot(mach.keyq, 142 + i * 38, 58, 34));
  mach.dom = box('dom', 10, 98, 306, 138, 'DOM', 'OS が持つ、画面の木');
  mach.dmgNote = el('text', { class: 'dl', x: 306, y: 112, 'text-anchor': 'end' }, mach.dom, '点線：描き直し待ち');
  const row = (y, name, key) => {
    const r = el('g', { class: 'row k-svc' }, mach.dom);
    el('rect', { class: 'r', x: 18, y: y - 12, width: 290, height: 24, rx: 4 }, r);
    el('rect', { class: 'dmg', x: 15, y: y - 15, width: 296, height: 30, rx: 6 }, r);
    el('text', { class: 'n', x: 26, y }, r, name);
    const v = el('text', { class: 'v', x: 126, y }, r, '');
    mach[key] = { g: r, v };
  };
  row(136, `Window ${ID('window')}`, 'rowTitle');
  row(166, `TextArea ${ID('text')}`, 'rowText');
  row(196, `Label ${ID('position')}`, 'rowLabel');
  mach.evq = box('evq', 326, 98, 120, 60, 'Editor 宛ての列');
  mach.evSlots = [0, 1].map((i) => slot(mach.evq, 332 + i * 58, 128, 54));
  mach.reqq = box('reqq', 326, 176, 120, 66, '要求の列');
  mach.reqSlots = [slot(mach.reqq, 332, 200, 108)];
  el('text', { class: 's', x: 336, y: 232 }, mach.reqq, '全部のアプリで 1 本');
  mach.paint = box('paint', 10, 252, 436, 78, '描く', 'render_scene → swap');
  const pg = el('g', { class: 'paint' }, mach.paint);
  el('rect', { class: 'track', x: 20, y: 282, width: 416, height: 12, rx: 3 }, pg);
  mach.paintFill = el('rect', { class: 'fill', x: 20, y: 282, width: 0, height: 12, rx: 3 }, pg);
  mach.paintPct = el('text', { class: 'pct', x: 20, y: 312 }, pg, '');
  mach.state = box('state', 494, 32, 260, 124, 'Editor が持つもの');
  const srow = (y, name, key) => {
    const r = el('g', { class: 'row k-app' }, mach.state);
    el('rect', { class: 'r', x: 500, y: y - 11, width: 248, height: 22, rx: 4 }, r);
    el('text', { class: 'n', x: 506, y }, r, name);
    const v = el('text', { class: 'v', x: 580, y }, r, '');
    mach[key] = { g: r, v };
    return r;
  };
  el('text', { class: 's', x: 742, y: 68, 'text-anchor': 'end' }, srow(68, 'body', 'sBody'), '文字は OS に');
  srow(92, 'dirty', 'sDirty');
  srow(116, 'title', 'sTitle');
  srow(140, 'line, col', 'sLc');
  mach.code = box('code', 494, 166, 260, 164, '動くコード');
  const lines = [['next', 'next()', 'イベントを 1 つ'], ['edited', 'edited()', 'dirty = true'], ['moved', 'moved()', '位置を覚える'], ['send', 'send_text()', 'OS に頼む'], ['idle', 'idle', '知らせまで眠る']];
  mach.lines = {};
  lines.forEach(([key, f, what], i) => {
    const y = 200 + i * 24;
    const ln = el('g', { class: 'code' }, mach.code);
    const g = el('g', { class: 'ln' }, ln);
    el('rect', { x: 500, y: y - 11, width: 248, height: 22, rx: 4 }, g);
    el('text', { class: 'f', x: 506, y }, g, f);
    el('text', { x: 610, y }, g, what);
    mach.lines[key] = g;
  });
  // the ways things go
  const arrow = (d) => el('path', { class: 'arrow', d }, svg);
  arrow('M122 68 H132'); arrow('M159 84 V98'); arrow('M316 150 H326');
  arrow('M446 140 H456'); arrow('M484 140 H489 V200 H500');
  arrow('M500 272 H489 V212 H484'); arrow('M456 212 H446'); arrow('M326 214 H316');
  mach.chips = el('g', {}, svg);
  mach.chipEls = {};
  mach.spots = [...svg.querySelectorAll('.spot')];
}
function pointOn(path, k) {
  const pts = path.map((p) => P[p]);
  const lens = []; let total = 0;
  for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); lens.push(l); total += l; }
  let d = k * total;
  for (let i = 0; i < lens.length; i++) { if (d <= lens[i] || i === lens.length - 1) { const u = lens[i] ? d / lens[i] : 0; return [lerp(pts[i][0], pts[i + 1][0], u), lerp(pts[i][1], pts[i + 1][1], u)]; } d -= lens[i]; }
  return pts[pts.length - 1];
}
function drawChips(S) {
  const seen = new Set();
  for (const c of S.chips) {
    seen.add(c.id);
    let g = mach.chipEls[c.id];
    if (!g) {
      g = el('g', { class: `chip k-${c.kind}${c.kind === 'ink' ? ' ink' : ''}` }, mach.chips);
      g.r = el('rect', { rx: 5, height: 20 }, g); g.t = el('text', { 'text-anchor': 'middle' }, g, '');
      mach.chipEls[c.id] = g;
    }
    setText(g.t, c.text);
    const w = Math.max(22, c.text.length * 6.9 + 12);
    setAttr(g.r, 'width', w.toFixed(1)); setAttr(g.r, 'x', (-w / 2).toFixed(1)); setAttr(g.r, 'y', -10);
    setAttr(g.t, 'y', 0.5);
    const [x, y] = pointOn(c.path, c.k);
    setAttr(g, 'transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    g.style.display = '';
  }
  for (const [id, g] of Object.entries(mach.chipEls)) if (!seen.has(id)) g.style.display = 'none';
}
const APP_STATE = { sleep: '眠っている', woken: '起こされた・CPU 待ち', run: '走っている', wait: '返事を待って眠る' };
function drawMachine(S) {
  const who = S.who;
  setAttr(mach.os, 'class', `m-side ${who === 'irq' ? 'k-irq' : 'k-svc'}${who === 'svc' || who === 'irq' ? ' on' : ''}`);
  setAttr(mach.ed, 'class', `m-side k-app${who === 'app' || who === 'call' ? ' on' : ''}`);
  setCls(mach.runIrq, 'on', who === 'irq');
  setCls(mach.runSvc, 'on', who === 'svc');
  setCls(mach.runApp, 'on', who === 'app' || who === 'call');
  // The Editor's badge says what it is doing: running, in OS_CALL, or why it is not.
  const runText = who === 'app' ? '走っている' : who === 'call' ? 'OS_CALL の中' : APP_STATE[S.appState];
  setText(mach.runAppT, runText);
  const rw = textWidth(runText, 11) + 16;
  setAttr(mach.runAppR, 'width', rw.toFixed(1)); setAttr(mach.runAppR, 'x', (752 - rw).toFixed(1));
  setAttr(mach.runAppT, 'x', (752 - rw / 2).toFixed(1));
  // queues
  setText(mach.kbdSlot.t, S.kbd || ''); setCls(mach.kbdSlot.g, 'full', !!S.kbd); mach.kbdSlot.g.setAttribute('class', `slot ${S.kbd ? 'full ' : ''}k-irq`);
  mach.keySlots.forEach((s, i) => { setText(s.t, S.keyq[i] || ''); s.g.setAttribute('class', `slot k-irq${S.keyq[i] ? ' full' : ''}`); });
  mach.evSlots.forEach((s, i) => { const v = S.evq[i] || ''; setText(s.t, v.replace(/^CARET .*/, 'CARET')); s.g.setAttribute('class', `slot k-svc${v ? ' full' : ''}`); });
  mach.reqSlots.forEach((s, i) => { const v = S.reqq[i] || ''; setText(s.t, v); s.g.setAttribute('class', `slot k-app${v ? ' full' : ''}`); });
  // the DOM
  const domRow = (r, v, hot, dmg) => { setText(r.v, v); setCls(r.g, 'changed', !!hot); setCls(r.g, 'damaged', !!dmg); };
  domRow(mach.rowTitle, `"${S.dom.title}"`, S.hot.title, S.dmg.title);
  domRow(mach.rowText, `"${S.dom.text}"`, S.hot.text, S.dmg.text);
  domRow(mach.rowLabel, `"${S.dom.label}"`, S.hot.label, S.dmg.label);
  mach.dmgNote.style.opacity = S.dmg.title || S.dmg.text || S.dmg.label ? '1' : '0';
  // the Editor
  setText(mach.sBody.v, 'TextField');
  const appRow = (r, v, hot) => { setText(r.v, v); setCls(r.g, 'changed', !!hot); };
  appRow(mach.sDirty, S.app.dirty, S.appHot.dirty);
  appRow(mach.sTitle, `"${S.app.title}"`, S.appHot.title);
  appRow(mach.sLc, S.app.lc, S.appHot.lc);
  for (const [k, ln] of Object.entries(mach.lines)) setCls(ln, 'on', S.line === k);
  // the paint
  const p = S.paint;
  setAttr(mach.paintFill, 'width', p ? (416 * clamp01(p.done)).toFixed(1) : 0);
  setText(mach.paintPct, p ? `${p.n} 回目：${man(p.n === 1 ? P1 : P2)} 命令のうち ${Math.round(clamp01(p.done) * 100)}%${p.paused ? '（止まっている）' : ''}` : 'いま描いているものはない');
  setCls(mach.paint, 'lit', !!p && !p.paused && who === 'svc');
  mach.paint.setAttribute('class', `box spot k-svc${p && !p.paused && who === 'svc' ? ' lit' : ''}`);
  // the wall
  mach.gatePoll.setAttribute('class', `gate${S.gate.poll ? ' on' : ''}`);
  mach.gateReq.setAttribute('class', `gate${S.gate.req ? ' on' : ''}`);
  setText(mach.gateReqT, S.gate.req || 'OS_CALL');
  // the spotlight
  for (const s of mach.spots) { const key = s.dataset.spot; setCls(s, 'faded', !!S.spot && !S.spot.includes(key)); }
  drawChips(S);
}

// ---- the CPU: the whole run, and the part being played magnified above it ----
const cpu = {};
function buildCpu() {
  const svg = $('cpu');
  svg.replaceChildren();
  const Wc = Math.max(300, svg.clientWidth || 900);
  cpu.W = Wc; cpu.H = 132;
  svg.setAttribute('viewBox', `0 0 ${Wc} ${cpu.H}`);
  const defs = el('defs', {}, svg);
  const pat = el('pattern', { id: 'hatch-call', width: 5, height: 5, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
  el('rect', { width: 5, height: 5, fill: 'var(--surface)' }, pat);
  el('rect', { width: 2.5, height: 5, fill: 'var(--c-app)' }, pat);
  cpu.Y = { lens: 16, lensH: 22, act: 42, link0: 66, link1: 92, main: 94, mainH: 12 };
  const Y = cpu.Y;
  cpu.lensSegs = SEGS.map((s) => el('rect', { class: `seg ${s.who}`, y: Y.lens, height: Y.lensH }, svg));
  cpu.acts = ACTS.map(([label]) => { const g = el('g', { class: 'act' }, svg); const r = el('rect', { y: Y.act, height: 5, rx: 1 }, g); const t = el('text', { y: Y.act + 15 }, g, label); return { g, r, t }; });
  cpu.lensFrame = el('rect', { class: 'lens-frame', x: 0.5, y: Y.lens - 0.5, width: Wc - 1, height: Y.lensH + 1, rx: 2 }, svg);
  cpu.link = el('polygon', { class: 'lens-link' }, svg);
  const X = (i) => (i / M.end) * Wc;
  SEGS.forEach((s) => el('rect', { class: `seg ${s.who}`, x: X(s.a), y: Y.main, width: Math.max(0, X(s.b) - X(s.a)), height: Y.mainH }, svg));
  cpu.win = el('rect', { class: 'lens-win', y: Y.main - 3, height: Y.mainH + 6, rx: 2 }, svg);
  // the frames that reached the screen
  const mom = (i, label) => { const g = el('g', { class: 'mom' }, svg); el('line', { x1: X(i), x2: X(i), y1: Y.main + Y.mainH, y2: Y.main + Y.mainH + 10 }, g); el('text', { x: X(i), y: Y.main + Y.mainH + 18, 'text-anchor': X(i) > Wc - 60 ? 'end' : 'middle' }, g, label); return g; };
  cpu.moms = [mom(M.swap0, `1 枚目：${CH}`), mom(M.swap1, '2 枚目：* と位置')];
  const ax = el('g', { class: 'axis' }, svg);
  el('text', { x: 0, y: Y.main + Y.mainH + 18 }, ax, '0');
  cpu.head = el('g', { class: 'head' }, svg);
  cpu.headLens = el('line', { y1: Y.lens - 6, y2: Y.act + 8 }, cpu.head);
  cpu.headMain = el('line', { y1: Y.main - 6, y2: Y.main + Y.mainH + 6 }, cpu.head);
  cpu.headBg = el('rect', { y: 0, height: 13, rx: 3 }, cpu.head);
  cpu.headT = el('text', { y: 6.5 }, cpu.head, '');
  const ends = el('g', { class: 'axis' }, svg);
  cpu.lensL = el('text', { y: Y.act + 26, x: 0 }, ends, '');
  cpu.lensR = el('text', { y: Y.act + 26, x: Wc, 'text-anchor': 'end' }, ends, '');
  const lg = $('legend'); lg.replaceChildren();
  for (const k of ['svc', 'app', 'call', 'irq', 'idle']) { const s = h('span', { class: WHO[k].k }, lg); h('i', { class: k === 'call' ? 'call' : '' }, s); s.append(WHO[k].name); }
}
function drawCpu(S) {
  const { W: Wc, Y } = cpu;
  const [w0, w1] = S.lens;
  const LX = (i) => ((i - w0) / (w1 - w0)) * Wc;
  SEGS.forEach((s, i) => {
    const a = Math.max(0, LX(s.a)), b = Math.min(Wc, LX(s.b));
    const r = cpu.lensSegs[i];
    if (b <= 0 || a >= Wc || b - a <= 0) { r.style.display = 'none'; return; }
    r.style.display = ''; setAttr(r, 'x', a.toFixed(2)); setAttr(r, 'width', (b - a).toFixed(2));
  });
  let lastEnd = -Infinity;
  ACTS.forEach(([label, ia, ib], i) => {
    const a = LX(ia), b = LX(ib), act = cpu.acts[i];
    if (b < 0 || a > Wc) { act.g.style.display = 'none'; return; }
    act.g.style.display = '';
    const x0 = Math.max(0, a), x1 = Math.min(Wc, Math.max(b, a + 1.5));
    setAttr(act.r, 'x', x0.toFixed(1)); setAttr(act.r, 'width', Math.max(1.5, x1 - x0).toFixed(1));
    const tw = textWidth(label, 10);
    const tx = Math.min(Wc - tw, Math.max(0, x0));
    const show = tx > lastEnd + 6;
    act.t.style.display = show ? '' : 'none';
    if (show) { setAttr(act.t, 'x', tx.toFixed(1)); lastEnd = tx + tw; }
  });
  const X = (i) => (i / M.end) * Wc;
  const mx0 = X(w0), mx1 = Math.max(X(w1), mx0 + 2);
  setAttr(cpu.win, 'x', mx0.toFixed(1)); setAttr(cpu.win, 'width', (mx1 - mx0).toFixed(1));
  setAttr(cpu.link, 'points', `0,${Y.act + 30} ${Wc},${Y.act + 30} ${mx1.toFixed(1)},${Y.main - 3} ${mx0.toFixed(1)},${Y.main - 3}`);
  const whole = w0 <= 1 && w1 >= M.end - 1;
  cpu.link.style.display = whole ? 'none' : '';
  cpu.win.style.display = whole ? 'none' : '';
  setText(cpu.lensL, whole ? '' : N(w0));
  setText(cpu.lensR, whole ? `${N(M.end)} 命令` : N(w1));
  // the playhead
  const hx = LX(S.instr), mxh = X(S.instr);
  setAttr(cpu.headLens, 'x1', hx.toFixed(1)); setAttr(cpu.headLens, 'x2', hx.toFixed(1));
  setAttr(cpu.headMain, 'x1', mxh.toFixed(1)); setAttr(cpu.headMain, 'x2', mxh.toFixed(1));
  const label = `${N(S.instr)} 命令目`;
  setText(cpu.headT, label);
  const tw = textWidth(label, 11) + 8;
  const tx = Math.min(Wc - tw, Math.max(0, hx - tw / 2));
  setAttr(cpu.headBg, 'x', tx.toFixed(1)); setAttr(cpu.headBg, 'width', tw.toFixed(1));
  setAttr(cpu.headT, 'x', (tx + 4).toFixed(1));
  cpu.moms.forEach((g, i) => setCls(g, 'passed', S.instr >= (i ? M.swap1 : M.swap0)));
}

// ---- the screen, the words ----
const FRAME_NAME = () => ['打つ前の画面', `1 枚目：${N(M.swap0)} 命令目の swap`, `2 枚目：${N(M.swap1)} 命令目の swap`];
function drawShot(S) {
  for (const b of shot.bands) {
    b.layers.forEach((d, i) => { const o = i === S.frame ? '1' : '0'; if (d.style.opacity !== o) d.style.opacity = o; });
    const fl = String(Math.max(0, S.flash) * 0.55);
    if (b.flash.style.opacity !== fl) b.flash.style.opacity = fl;
  }
  for (const [k, p] of Object.entries(shot.pend)) setCls(p.el, 'on', !!S.pend[k]);
  setText($('shot-name'), FRAME_NAME()[S.frame]);
  const notes = [];
  if (S.pend.text) notes.push(`DOM の TextArea にはもう「${CH}」が入っている`);
  if (S.pend.title) notes.push(`DOM のタイトルはもう「${TITLE1}」`);
  if (S.pend.label) notes.push(`DOM の位置はもう「${POS1}」`);
  const note = $('shot-note');
  const html = notes.length ? `<span class="p">点線の所</span>：${esc(notes.join('、'))}。画面はまだ前のまま（描いて swap するまで変わらない）。` : S.frame === 0 ? 'エミュレータが出した画面の一部（Editor の窓とタスクバー）です。' : '画面は DOM と同じになった。';
  if (note.innerHTML !== html) note.innerHTML = html;
}
// On a narrow screen the figure scrolls sideways: bring the side the step happens on into view.
let shownFocus = null;
function follow(S) {
  const wrap = $('machine-wrap');
  const focus = STEPS[S.mark].focus;
  if (focus === shownFocus || wrap.scrollWidth <= wrap.clientWidth + 1) return;
  shownFocus = focus;
  const left = focus === 'app' ? wrap.scrollWidth - wrap.clientWidth : 0;
  wrap.scrollTo({ left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
function drawWords(S) {
  const st = STEPS[S.mark];
  const k = WHO[S.who].k;
  const hd = $('headline');
  const key = `${S.mark}|${S.who}`;
  if (hd.dataset.key !== key) {
    hd.dataset.key = key;
    hd.className = `headline ${k}`;
    hd.replaceChildren();
    h('span', { class: 'no' }, hd, String(S.mark + 1));
    h('span', {}, hd, st.title);
    h('span', { class: 'who' }, hd, `CPU：${WHO[S.who].name}`);
  }
  setText($('now-text'), st.text());
  $('clock').innerHTML = `手順 <b>${S.mark + 1}</b> / ${STEPS.length} · <b>${N(S.instr)}</b> 命令目`;
}
function render(t) {
  const S = stateAt(t);
  drawShot(S); drawMachine(S); drawCpu(S); drawWords(S); follow(S);
}

// ================================================================== the rest of the page ==================================================================
function fillPage() {
  if (D.map) { $('back').hidden = false; $('map-link').href = D.map; }
  const share = (P1 + P2) / M.end;
  $('lead').textContent = `Editor で ${CH} を 1 回打った記録を、CPU が実行した命令の数で追います。${CH} を DOM に入れるのは ${N(M.insertOut - M.insertIn)} 命令、画面に描くのは ${man(P1)} 命令で、描き終わる前に Editor はもうタイトルの * を頼んでいます。`;
  const tiles = [
    [N(M.insertOut - M.insertIn), '命令', `${CH} を DOM に入れる`],
    [man(P1).replace(' 万', ''), P1 >= 10000 ? '万命令' : '命令', `1 回目の描画（${CH} が画面に）`],
    ['2', '往復', 'Editor が OS に頼む（タイトルと位置）'],
    [man(P2).replace(' 万', ''), P2 >= 10000 ? '万命令' : '命令', '2 回目の描画（* と位置）'],
  ];
  const tl = $('tiles'); tl.replaceChildren();
  for (const [v, u, l] of tiles) { const d = h('div', { class: 'tile' }, tl); const vv = h('div', { class: 'v' }, d, v); h('small', {}, vv, u); h('div', { class: 'l' }, d, l); }
  // where the instructions went
  const svcAll = spent('svc', 0, M.end), paint = P1 + P2;
  const rows = [
    ['描く', '2 回、render_scene', paint, 'svc'],
    ['service task のほか', `${CH} を入れる・知らせる・答える`, svcAll - paint, 'svc'],
    ['OS_CALL の中', 'Editor のために OS が働く', spent('call', 0, M.end), 'call'],
    ['割り込み・切り替え', 'キー、タイマー、スレッドの切り替え', spent('irq', 0, M.end), 'irq'],
    ['Editor のコード', 'next、edited、moved、send_text', spent('app', 0, M.end), 'app'],
    ['何もしていない', '', spent('idle', 0, M.end), 'idle'],
  ].filter((r) => r[2] / M.end >= 0.005).sort((a, b) => b[2] - a[2]);
  $('h-where').textContent = `${CH} 1 文字で ${man(M.end)} 命令。${Math.round(share * 100)}% は描くこと`;
  const bars = $('bars'); bars.replaceChildren();
  const max = rows[0][2];
  for (const [name, sub, n, k] of rows) {
    const r = h('div', { class: `bar ${WHO[k].k}` }, bars);
    const nm = h('div', { class: 'name' }, r, name); if (sub) h('small', {}, nm, sub);
    const tr = h('div', { class: 'track' }, r); const fb = h('div', { class: `fillb${k === 'call' ? ' call' : ''}` }, tr); fb.style.width = `${(n / max) * 100}%`;
    const num = h('div', { class: 'num' }, r, man(n)); h('small', {}, num, `${Math.round((n / M.end) * 100)}%`);
  }
  $('bars-cap').textContent = `キーの割り込みから 2 枚目の swap のあとまでの ${N(M.end)} 命令を、そのとき CPU を使っていたもので分けたもの。色は上の帯と同じです。`;
  // sources
  const src = $('sources'); src.replaceChildren();
  const b = T.build || {};
  const repos = esc(Object.entries(b.sources || {}).map(([k, v]) => `${k.replace(/^.*\//, '')} ${v}`).join('、'));
  const items = [
    `記録：「${esc(T.title)}」（${esc((T.date || '').slice(0, 10))}、<code>make atlas-trace</code>）。MyOS をエミュレータで起動し、Editor に ${esc(CH)} を打って、${(T.watched || []).length} 個の関数の出入り、割り込み、スレッドの切り替え、画面の swap を、そのときまでに実行した命令の数と一緒に残したものです。ソースは ${repos}。`,
    '画面の絵は、swap のたびにエミュレータが残した本物の画素です（Editor の窓とタスクバー）。点線は、前後のフレームで画素が違う所を、ページが自分で比べて見つけたものです。',
    `記録は <code>screen.next_frame</code> で 1 枚ずつ進めて取りました。DOM を読むと、そのための仕事がゲストの中で走ってしまうからです。途中で一度（${N(400000)} 命令目あたり）エミュレータが次の指示を待って止まりましたが、ゲストからは見えません。`,
    'タイマーの割り込みは、エミュレータの決まりで、前の刻みから少なくとも 20 万命令を走らせてから入ります。手順 6 で Editor が描きかけの途中に割り込めたのは、そのためです。',
    '図の形と言葉は、この流れのために手で描いたものです。数と順番は記録から読んでいて、記録が筋書きの順に並ばなくなると、ページの上に警告が出ます。',
    `「CPU が何をしていたか」の色分け：スレッドが割り込みや syscall でカーネルに入ってから iret で戻るまでをカーネル側とし、Editor の syscall（OS_CALL）の中は「OS_CALL の中」、それ以外は「割り込み・切り替え」としました。`,
  ];
  for (const it of items) { const li = h('li', {}, src); li.innerHTML = it; }
  $('footer').textContent = `${D.title || ''} · 流れ「キーを打つ」の手描きの版`;
}

// ================================================================== start ==================================================================
let film = { redraw() {} };
if (missing.length) {
  const w = $('warn');
  w.hidden = false;
  w.textContent = `この記録（${T.title}、${(T.date || '').slice(0, 10)}）は、このページの筋書きの順に並んでいません。見つからなかった所：${missing.join('、')}。記録を取り直したなら、ページの手順を記録に合わせて直す必要があります。`;
  $('film').hidden = true;
} else {
  buildShot(); buildMachine(); buildCpu(); fillPage();
  // the chapters of the course that read this x in the code: the flow's 学ぶ lines (docs/atlas/flows/key.md), linked
  // where the set has the pages beside the film
  const learn = (D.flow.learn || []).filter((l) => D.pages && D.pages[l.page]), cl = $('course-link');
  if (learn.length) {
    cl.append('→ コードを読みながら学ぶ：');
    learn.forEach((l, j) => { if (j) cl.append('・'); h('a', { href: D.pages[l.page] }, cl, l.label); });
    cl.hidden = false;
  }
  const f = createFilm({
    marks: MARKS, restAt, render, section: $('film'), stage: $('stage'), rail: $('rail'), slider: $('slider'), speed: $('speed'),
    controls: { first: $('b-first'), prev: $('b-prev'), next: $('b-next'), play: $('b-play') },
  });
  film = { redraw: () => render(f.time) };
  buildPend();
  addEventListener('resize', () => { sizeShot(); buildCpu(); render(f.time); });
  if (location.hash === '#debug') { window.__film = f; window.__marks = MARKS; window.__restAt = restAt; window.__M = M; window.__segs = SEGS; }
}
