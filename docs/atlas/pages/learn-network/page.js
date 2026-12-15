// 第 13 章「ネットワーク」. The text and its code scroll on the left; the figure on the right stays and shows the step
// being read. Every figure is drawn from data/chapter.json, which record.py wrote from one recorded ping between two
// machines (A pings B: the captures, both emulators' timelines and call traces, B's profile, the ring left in each
// kernel, the clock's base read from each) and from the measurements around it (the same ping without the recording,
// one frame's hold, the flood with the kernel as built and with the old drain_hw and what flood.py printed, the
// exercise with B on another MAC address and A's timeline meanwhile).
// include: _course/course.js

// ---- the run, in the numbers the text quotes ----
const FX = C.facts, EV = C.event, PL = C.plain, FL = C.flood || {}, HO = C.holds || { echoes: [] }, TRY = C.try || {};
const MA = EV.machines.A, MB = EV.machines.B, ASK = EV.ask, CLK = EV.clock, COST = EV.echo_cost;
const bytesOf = (h) => (h.match(/../g) || []).map((x) => parseInt(x, 16));
const F = EV.frames.map((f) => ({ ...f, b: bytesOf(f.hex) }));
const byName = (n) => F.find((f) => f.name === n);
const FARP = byName('arp_request'), FREP = byName('arp_reply'), FECHO = byName('echo_request'), FBACK = byName('echo_reply');
const h2 = (x) => x.toString(16).padStart(2, '0');
const macOf = (b, at) => b.slice(at, at + 6).map(h2).join(':');
const ipOf = (b, at) => b.slice(at, at + 4).join('.');
const u16 = (b, at) => (b[at] << 8) | b[at + 1];
const HX = (x, w = 4) => (x == null ? '?' : `0x${(x >>> 0).toString(16).toUpperCase().padStart(w, '0')}`);
const fix = (x, d = 1) => (x == null ? null : (Math.round(x * 10 ** d) / 10 ** d).toFixed(d));
const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const busy = (xs) => median((xs || []).filter((x) => x >= 2));
const L = FX.layout;
const at = (layer, word) => (L[layer].find((r) => r[2].toLowerCase().startsWith(word.toLowerCase())) || [null])[0];
// offsets in a frame: Ethernet's header, then ARP's packet or IPv4's header and ICMP's message
const ETH_LEN = FX['eth.HEADER_LEN'], IP_LEN = FX['ip.HEADER_LEN'], ICMP_LEN = FX['icmp.HEADER_LEN'];
const O = {
  dst: at('eth', 'destination'), src: at('eth', 'source'), type: at('eth', 'EtherType'),
  hrd: ETH_LEN + at('arp', 'hardware type'), pro: ETH_LEN + at('arp', 'protocol type'), hln: ETH_LEN + at('arp', 'hardware address length'),
  pln: ETH_LEN + at('arp', 'protocol address length'), op: ETH_LEN + at('arp', 'operation'), sha: ETH_LEN + at('arp', 'sender hardware'),
  spa: ETH_LEN + at('arp', 'sender protocol'), tha: ETH_LEN + at('arp', 'target hardware'), tpa: ETH_LEN + at('arp', 'target protocol'),
  vihl: ETH_LEN + at('ip', 'Version'), total: ETH_LEN + at('ip', 'Total Length'), ident: ETH_LEN + at('ip', 'Identification'),
  ttl: ETH_LEN + at('ip', 'Time to Live'), proto: ETH_LEN + at('ip', 'Protocol'), ipsum: ETH_LEN + at('ip', 'Header Checksum'),
  ipsrc: ETH_LEN + at('ip', 'Source Address'), ipdst: ETH_LEN + at('ip', 'Destination Address'),
  itype: ETH_LEN + IP_LEN + at('icmp', 'Type'), icode: ETH_LEN + IP_LEN + at('icmp', 'Code'), isum: ETH_LEN + IP_LEN + at('icmp', 'Checksum'),
  iid: ETH_LEN + IP_LEN + at('icmp', 'Identifier'), iseq: ETH_LEN + IP_LEN + at('icmp', 'Sequence'), data: ETH_LEN + IP_LEN + at('icmp', 'Data'),
};
const MAC_A = macOf(FARP.b, O.src), MAC_B = macOf(FREP.b, O.src);
const IP_A = ipOf(FARP.b, O.spa), IP_B = ipOf(FARP.b, O.tpa);
const PID = Number(((EV.exit || '').match(/pid (\d+)/) || [])[1]);
const RING = EV.ring;
const slotOf = (m, frame) => { const s = Object.entries(RING[m].slots).find(([, hex]) => frame.hex.startsWith(hex.slice(0, 2 * Math.min(60, hex.length / 2)))); return s ? Number(s[0]) : null; };
const SLOT_ARP = slotOf('B', FARP), SLOT_ECHO = slotOf('B', FECHO);
const SLOT_STRIDE = (RING.B.at.g_lengths - RING.B.at.g_slots) / FX['k.SLOTS'];
const bOf = MB.frames, aOf = MA.frames;   // per frame received: B (ARP request, echo request), A (ARP reply, echo reply)
const ECHO_B = bOf[1], ARP_B = bOf[0], ARP_A = aOf[0], ECHO_A = aOf[1];
const stage = Object.fromEntries(COST.stages);
const leaf = Object.fromEntries(COST.leaves.map(([fn, n, calls]) => [fn, { n, calls }]));
const sums = COST.checksums;   // [first, last, instructions] of each checksum.compute, in the order they ran
const wordsOf = (n) => n / 2;
const perWord = sums.length >= 2 ? (Math.max(...sums.map((s) => s[2])) - Math.min(...sums.map((s) => s[2]))) / (wordsOf(FX['icmp.HEADER_LEN'] + FX['c.PING_DATA_LEN']) - wordsOf(IP_LEN)) : null;
const ipSumWords = Array.from({ length: IP_LEN / 2 }, (_, j) => u16(FECHO.b, ETH_LEN + 2 * j));
function sumSteps(words) {
  // checksum.add: add_word, a carry out of 16 bits comes back as 1
  const out = [];
  let total = 0;
  for (const w of words) { let t = total + w; const carry = t > 0xFFFF; if (carry) t -= 0xFFFF; out.push({ w, t, carry }); total = t; }
  return out;
}
const SUM = sumSteps(ipSumWords);
const ipCheck = (~SUM[SUM.length - 1].t) & 0xFFFF;
const icmpSumWords = Array.from({ length: (FECHO.len - ETH_LEN - IP_LEN) / 2 }, (_, j) => u16(FECHO.b, ETH_LEN + IP_LEN + 2 * j));
const ISUM = sumSteps(icmpSumWords);
const changed = FECHO.b.map((x, i) => x !== FBACK.b[i]);
const changedN = changed.filter(Boolean).length;
if (u16(FECHO.b, O.ipsum) !== u16(FBACK.b, O.ipsum)) console.warn('章: IPv4 の検査和が要求と返事で違う：7 節の文と合わない');
if (u16(FECHO.b, O.ident) !== u16(FBACK.b, O.ident)) console.warn('章: Identification が要求と返事で違う：7 節の文と合わない');
const ipS = (lines) => { const t = lines.join('\n'); const g = (re) => Number((t.match(re) || [])[1]); return { rx: g(/rx (\d+) frames/), tx: g(/tx (\d+) frames/), arpIn: g(/arp in (\d+)/), arpOut: g(/arp in \d+, out (\d+)/), icmpIn: g(/icmp in (\d+)/), icmpOut: g(/icmp in \d+, out (\d+)/) }; };
const IPS = { A: ipS(EV.ip_s.A), B: ipS(EV.ip_s.B) };
if (JSON.stringify(IPS.A) !== JSON.stringify(IPS.B)) console.warn('章: ip -s の数が A と B で違う：8 節の文と合わない');
const plainSame = PL && ['A', 'B'].every((m) => JSON.stringify(PL[m].rx_spans) === JSON.stringify(EV.machines[m].rx_spans));
if (!plainSame) console.warn('章: 記録なしの ping と、フレームごとの命令の数が違う：1 節の文と合わない');
const timeOf = (line) => ((line || '').match(/time=([\d.]+) ms/) || [])[1];
const PLAIN_TIME = timeOf(PL.printed[1]), EVENT_TIME = timeOf(EV.printed[1]);
const FB = FL.built || {}, FO = FL.old || {};
// what the text says of this run, checked against it: a run recorded again that differs warns
const claim = (ok, what) => { if (!ok) console.warn(`章: 記録が文と合わない：${what}`); };
claim(aOf.every((fr) => fr.owner === 'compositor' && fr.reason === 'tick'), 'A ではフレームが届いた時コンポジタが動いていて、スレッドは刻みを待った（5・8 節）');
claim(bOf.every((fr) => fr.owner === 'idle' && fr.reason === 'idle'), 'B は空きで、すぐスレッドへ切り替わった（5・8 節）');
claim([CLK.sent.clock, CLK.reply.clock].every((c) => (c & (FX['emu.CLOCK_UNITS'] - 1)) === FX['emu.CLOCK_UNITS'] - 1), '2 回の時計の読みは、どちらも刻みの最後の目盛り（8 節）');
claim(COST.leaves.filter(([fn]) => /copy/.test(fn)).every(([fn]) => ['bytes.copy', 'bytes.overlapping_copy'].includes(fn)) && (leaf['Bytes.put_bytes'] || {}).calls === 1 && (leaf['bytes.copy'] || {}).calls === 1, 'echo の中でバイトの並びをまとめて写すのは put_bytes の 1 回（bytes.copy）だけ（6・7 節）');
claim(!SUM.some((r) => r.carry) && ISUM.some((r) => r.carry), 'IPv4 の見出しの和はあふれず、ICMP の和はあふれた（6 節）');
claim(bOf.length === 2 && F.filter((f) => f.to === 'B').map((f) => f.name).join() === 'arp_request,echo_request', 'B が受けたのは ARP の要求、echo の要求の順（5・9 節）');
claim(FB.during && FB.during.ended_in_flood && FB.during.code === 0, '洪水の最中に打った ip が、洪水のうちに終わった（5 節）');
claim(ASK.sleep_to === 'compositor' || ASK.sleep_to === 'idle', 'ping が眠ったあと CPU を得たのはコンポジタか空き（2 節）');
const cardErrors = ['A', 'B'].reduce((n, m) => n + (EV.report[m] ? Number(EV.report[m].dma) + Number(EV.report[m].socket) : NaN), 0);
claim(cardErrors === 0, 'カードがしくじった命令は 0 で、ERROR は一度も立たなかった（4 節）');
claim(FB.ticks_per_s && FB.ticks_per_s.flood > 0 && FB.idle_share && FB.idle_share.flood < 0.1, '今の作りでは洪水のあいだも刻みが進み、CPU はほとんど休まなかった（5 節）');
const phase = (run, ph) => (run.samples || []).filter((s) => s[2] === ph);
const stuck = (() => {   // the longest stretch of the flood in which the old kernel's tick count stood still
  const s = phase(FO, 'flood');
  let best = 0;
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length && s[j][1] === s[i][1]; j++) best = Math.max(best, s[j][0] - s[i][0]);
  return best;
})();
// the old kernel's count as the flood ended and at the first reading after it: the timer brought it up to the clock
const oldJump = (() => { const f = phase(FO, 'flood'), a = phase(FO, 'after'); return f.length && a.length ? [f[f.length - 1][1], a[0][1]] : null; })();
const reportN = (r, k) => (r && r.report ? Number(r.report[k]) : null);
const stackRxOf = (r) => Number(((r.ip_s || {}).output || '').match(/rx (\d+) frames/)?.[1]);
if (FB.report && reportN(FB, 'rx_frames') !== stackRxOf(FB)) console.warn('章: 洪水で、カードが手放した数とスタックが受けた数が違う');
const H98 = HO.echoes.find((e) => e.frame === FECHO.len) || HO.echoes[0] || {}, H1514 = HO.echoes.find((e) => e.frame !== FECHO.len) || {};
const tickBits = 32 - Math.log2(FX['emu.CLOCK_UNITS']);
const V = {
  frames: F.length, regs: ['CMD', 'STATUS', 'ADDR', 'LEN'].filter((r) => FX[`emu.NET_${r}_ADDR`] != null).length, slots: FX['k.SLOTS'],
  macLen: FARP.b[O.hln], runPortA: FX['run.machines'][0][2], runPortB: FX['run.machines'][0][3], portA: EV.ports.A, portB: EV.ports.B,
  prefix: FX['os.PREFIX_LENGTH'], fifo: FX['emu.NET_RX_FIFO_DEPTH'],
  tArpReply: fix(FREP.sent_ms, 1), tEcho: fix(FECHO.sent_ms, 1), tEchoReply: fix(FBACK.got_ms, 1),
  speedRec: busy(MA.speed) * 100, speedPlain: busy(PL.A.speed) * 100,
  seq: u16(FECHO.b, O.iseq), osCall: FX['c.syscalls'].OS_CALL, svcPing: FX['c.services'].NET_PING, svcResult: FX['c.services'].NET_PING_RESULT,
  ipBytes: FARP.b[O.pln], pingBefore: fix(-ASK.net_ping_ms, 1), pings: FX['os.PINGS'], ethHeader: ETH_LEN, ipHeader: IP_LEN, icmpHeader: ICMP_LEN,
  pingData: FX['c.PING_DATA_LEN'], dataFirst: FECHO.b[O.data], dataSecond: FECHO.b[O.data + 1], dataLast: FECHO.b[FECHO.b.length - 1],
  buildN: ASK.steps['ipv4.write_header'][1] - ASK.steps['ipv4.write_header'][0] + ASK.steps['icmp.write_echo'][1] - ASK.steps['icmp.write_echo'][0],
  arpEntries: FX['arp.ENTRIES'], waits: FX['os.WAITS'], arpRetry: FX['os.ARP_RETRY_TICKS'], pingN: ASK.ping[1] - ASK.ping[0],
  procNet: FX['c.process_signal_NET'], sleepMs: fix(ASK.sleep_ms, 1),
  hrd: u16(FARP.b, O.hrd), hln: FARP.b[O.hln], pln: FARP.b[O.pln], opReq: u16(FARP.b, O.op), opRep: u16(FREP.b, O.op), arpPacket: FX['arp.PACKET_LEN'],
  arpLen: ETH_LEN + FX['arp.PACKET_LEN'], minFrameLen: FX['eth.MIN_FRAME_LEN'], padLen: FX['eth.MIN_FRAME_LEN'] - ETH_LEN - FX['arp.PACKET_LEN'],
  arpN: COST.arp_total, lifetime: FX['arp.LIFETIME_TICKS'], lifetimeS: FX['arp.LIFETIME_TICKS'] / FX['ping.TICKS_PER_SECOND'],
  relN: ARP_A.send[0] - ARP_A.receive[0],
  cmdTx: FX['emu.NET_CMD_TX'], cmdRx: FX['emu.NET_CMD_RX'], f0len: FARP.len, f2len: FECHO.len, minFrame: FX['emu.NET_MIN_FRAME'], maxFrame: FX['emu.NET_MAX_FRAME'],
  bitError: FX['emu.NET_STATUS_ERROR'], bitErrorNo: Math.log2(FX['emu.NET_STATUS_ERROR']), cardErrors, fcsLen: FX['eth.FCS_LEN'],
  irqBit: FX['emu.IRQ_NET_BIT'], irqMask: FX['k.IRQ_CAUSE_NET'], serviceEvery: FX['emu.SERVICE_EVERY'],
  slotArp: SLOT_ARP, slotEcho: SLOT_ECHO, drainN: ECHO_B.drain[1] - ECHO_B.drain[0], bSwitch: ECHO_B.switch - ECHO_B.irq,
  aWait1: ARP_A.switch - ARP_A.irq, aWait2: ECHO_A.switch - ECHO_A.irq, framesPerPass: FX['os.FRAMES_PER_PASS'],
  // the flooder sends for flood_s seconds exactly; flood_wall_s also holds its start and the last readings
  floodRateMan: FB.frames_sent && FB.flood_s ? Math.round(FB.frames_sent / FB.flood_s / 1e4) : null, floodS: FB.flood_s, floodSent: FB.frames_sent,
  tickRate: 1e6 / FX['run.timer_us'], ticksFlood: (FB.ticks_per_s || {}).flood, ipDuring: FB.during ? fix(FB.during.seconds, 2) : null,
  stackRx: stackRxOf(FB), oldStuckS: fix(stuck, 1), oldCardRx: reportN(FO, 'rx_frames'), oldStackRx: stackRxOf(FO),
  floodSpeed: FB.speed_m && FB.speed_m.flood ? FB.speed_m.flood * 100 : null,
  oldJump: oldJump ? oldJump[1] - oldJump[0] : null, floodEvery: fix(FB.every_s, 1),
  ethN: stage.eth, ipLen: u16(FECHO.b, O.total), ipN: stage.ip, icmpLen: FECHO.len - ETH_LEN - IP_LEN, typeReq: FECHO.b[O.itype], typeRep: FBACK.b[O.itype],
  ident: u16(FECHO.b, O.iid), idBits: Math.log2(FX['os.ID_MASK'] + 1), icmpN: stage.icmp, icmpWords: icmpSumWords.length, icmpCarries: ISUM.filter((r) => r.carry).length, version: FECHO.b[O.vihl] >> 4, ihl: FECHO.b[O.vihl] & 15, code0: FECHO.b[O.icode], ipWords: IP_LEN / 2,
  ttl: FX['ip.DEFAULT_TTL'], copyN: (leaf['bytes.copy'] || {}).n, changed: changedN, idRep: u16(FBACK.b, O.ident),
  echoN: COST.total, replyN: stage.reply, words: COST.words, sums: sums.length,
  perWord: perWord, be16Incl: COST.be16_calls ? COST.be16_inclusive / COST.be16_calls : null, be16Loop: COST.be16_calls && COST.loops_by_fn ? COST.loops_by_fn['Bytes.be16'] / COST.be16_calls : null, shiftBy: null,
  loopN: COST.shift_loops, loopPct: pct(COST.shift_loops, COST.total), holdsN: (leaf['Bytes.holds'] || {}).n, holdsPct: pct((leaf['Bytes.holds'] || {}).n, COST.total),
  aSwitch2Ms: fix(ECHO_A.switch_ms, 1), pid: PID, clockUnits: FX['emu.CLOCK_UNITS'], tickBits, clockShift: Math.log2(FX['emu.CLOCK_UNITS']),
  msPerTick: 1000 / FX['ping.TICKS_PER_SECOND'], arpRetryMs: FX['os.ARP_RETRY_TICKS'] * 1000 / FX['ping.TICKS_PER_SECOND'], rttUnits: CLK.rtt_units, rttTicks: CLK.rtt_units / FX['emu.CLOCK_UNITS'], unitMax: FX['emu.CLOCK_UNITS'] - 1,
  minInstrs: FX['emu.MIN_INSTRS_PER_TICK'], timerLag: FX['emu.TIMER_LAG'], ticksBetween: CLK.ticks_between.length, wallBetween: fix(CLK.reply.ms - CLK.sent.ms, 1),
  ipRx: IPS.A.rx, ipTx: IPS.A.tx, arpIn: IPS.A.arpIn, arpOut: IPS.A.arpOut, icmpIn: IPS.A.icmpIn, icmpOut: IPS.A.icmpOut,
  holdArpB: MB.rx_spans[0], hold98: H98.frame, holdN98: H98.instrs, hold1514: H1514.frame, holdN1514: H1514.instrs, holdMs1514: fix(H1514.ms, 1),
  holdTimes: H1514.instrs ? Math.floor(H1514.instrs / FX['emu.MIN_INSTRS_PER_TICK']) : null,
  arpTries: FX['os.ARP_TRIES'], arpPerS: FX['ping.TICKS_PER_SECOND'] / FX['os.ARP_RETRY_TICKS'], arpGiveUp: FX['os.ARP_RETRY_TICKS'] * FX['os.ARP_TRIES'],
  defaultCount: FX['ping.DEFAULT_COUNT'], trySeconds: TRY.seconds, floodSeconds: FO.seconds, e2eS: C.e2e ? C.e2e.seconds : null,
};
const shiftLine = (EV.masm_shift || []).find((l) => /^\s*movi\s+r1,\s*\d+/.test(l));
V.shiftBy = shiftLine ? Number(shiftLine.match(/(\d+)\s*$/)[1]) : null;
const X = {
  // a tick can take the CPU from ping between its question and its sleep; said so when it did
  preemptNote: ASK.preempted ? `答えをたずねた直後、眠る前に${ASK.preempted.by_tick ? 'タイマーの刻みが来て' : ''}、CPU を${({ compositor: 'コンポジタ', net: 'ネットワークのスレッド', idle: '空き' })[ASK.preempted.to] || ASK.preempted.to}に取られていた（${fix(ASK.preempted.out_ms, 1)} ms から ${fix(ASK.preempted.back_ms, 1)} ms まで）。` : '',
  // how ping got the CPU back once the reply had come: at a tick, or as soon as the thread that told it slept
  wakeHow: ASK.wake_tick ? `次の刻み（${fix(ASK.wake_tick_ms, 1)} ms）で CPU を得て` : `ネットワークのスレッドが眠ると、すぐ CPU を得て（${fix(ASK.wake_ms, 1)} ms）`,
  // the exercise's ARP requests on the host's clock: the gaps between them
  tryGaps: (TRY.frames || []).slice(1).map((f, i) => `${Math.round((f[0] - TRY.frames[i][0]) * 1000)} ms`).join(' と '),
  tryMacB: TRY.mac_b, tryIpB: TRY.mac_b ? `${IP_A.split('.').slice(0, 3).join('.')}.${parseInt(TRY.mac_b.split(':').pop(), 16)}` : null,
  // the same ping without the recording: its time= against the recorded one's
  plainTime: PLAIN_TIME === EVENT_TIME ? `ping が出した time= も、同じ ${PLAIN_TIME} ms だった。`
    : `ただ、その回の ping が出した time= は ${PLAIN_TIME} ms で、記録した回の ${EVENT_TIME} ms と違った。time= は命令の数ではなく、時計の刻みで決まるからだ（8 節）。`,
  floodIdle: FB.idle_share && FB.idle_share.flood != null ? pct(FB.idle_share.flood, 1) : null,
  ipA: IP_A, ipB: IP_B, line: EV.line, macA: MAC_A, macB: MAC_B, host: FX['run.host'], lastA: h2(FARP.b[O.src + 5]), lastB: h2(FREP.b[O.src + 5]),
  net3: IP_A.split('.').slice(0, 3).join('.'), bootA: (EV.boot.A || [])[0], dstHex: HX(FECHO.b.slice(O.ipdst, O.ipdst + 4).reduce((a, x) => a * 256 + x, 0), 8),
  clockSent: HX(CLK.sent.clock, 8), clockReply: HX(CLK.reply.clock, 8), clockBase: HX(CLK.base, 8), kSent: HX(CLK.sent.kernel, 8), kReply: HX(CLK.reply.kernel, 8), bcast: macOf(FARP.b, O.dst), typeArp: HX(u16(FARP.b, O.type)), typeIp: HX(u16(FECHO.b, O.type)),
  arpTx: HX(EV.symbols.g_arp_tx, 8), regCmd: HX(FX['emu.NET_CMD_ADDR'], 8), regStatus: HX(FX['emu.NET_STATUS_ADDR'], 8), regAddr: HX(FX['emu.NET_ADDR_ADDR'], 8),
  regLen: HX(FX['emu.NET_LEN_ADDR'], 8), slotAddr: HX(RING.B.at.g_slots + SLOT_ECHO * SLOT_STRIDE, 8), ipSum: HX(u16(FECHO.b, O.ipsum)),
  allOnes: HX(SUM[SUM.length - 1].t), timeText: ((EV.printed[1] || '').match(/time=([\d.]+) ms/) || [])[1],
  // the old kernel's count moved once in the middle of the flood (the handler got out for a moment): said so, when it did
  oldNote: (() => { const f = phase(FO, 'flood'); const moves = f.filter((x, i) => i && x[1] !== f[i - 1][1]).length; return moves ? `洪水の途中でも ${moves} 度、処理が抜けて数が時計に追いついたが、またすぐ止まった。` : ''; })(),
  // the calm count, read every half second, jumps by these: the idle kernel holds the timer back and counts at once
  calmSteps: (() => {
    const seen = {};
    for (const ph of ['calm', 'after']) { const run = phase(FB, ph); run.slice(1).forEach((x, i) => { const d = x[1] - run[i][1]; seen[d] = (seen[d] || 0) + 1; }); }
    const common = Object.entries(seen).filter(([, n]) => n >= 2).map(([d]) => Number(d)).sort((a, b) => a - b);
    return common.length >= 2 ? common.map(nf).join(' か ') : null;
  })(),
};
// why the exercise's gaps between ARP requests are what they are, from A's timeline (try_ping.py): a gap longer than
// its ticks say began with A working without a break, and few ticks came in that stretch (§8's floor)
{
  const ORD = ['1 つ目', '2 つ目', '3 つ目', '4 つ目'];
  const B = (TRY.between || []).map((b, i) => ({ ...b, i, extra: b.ms - V.arpRetryMs, len: b.longest ? b.longest[1] - b.longest[0] : 0 }));
  const long = B.filter((b) => b.extra > 5), even = B.filter((b) => b.extra <= 5);
  claim(long.every((b) => b.longest && b.len >= 0.8 * b.extra && b.longest[2] * V.msPerTick < b.len / 2), 'やってみる 3：長かった間には、刻みのまばらな長い仕事があった（10 節）');
  claim(even.every((b) => b.extra > -5), 'やってみる 3：ほかの間は刻みの数どおり（10 節）');
  X.tryWhy = B.length ? [
    ...long.map((b) => `${ORD[b.i]}が ${fix(b.extra, 0)} ms 長いのは、${b.longest[0] < 1 ? 'そのはじめに' : `始まって ${fix(b.longest[0], 0)} ms 後から`} A が${b.longest[3].some((n) => /paint|damaged/.test(n)) ? '画面を描き直すのに' : ''} ${fix(b.len, 1)} ms 続けて働き、そのあいだ刻みが ${b.longest[2]} つしか来なかったからだ（働いている CPU には、刻みは前の刻みから ${nf(V.minInstrs)} 命令たつまで来ない：8 節。遅れた刻みの一部はあとから数え直されるので、差は ${fix(b.len - b.longest[2] * V.msPerTick, 1)} ms より小さい）。`),
    even.length ? `${even.map((b) => ORD[b.i]).join('と')}は、続けて働いたのが長くて ${fix(Math.max(...even.map((b) => b.len)), 1)} ms で、刻みの数どおりだった。` : '',
  ].join('') : '';
}

// §8: the ticks between the two readings that came before the floor, and why: the network thread had handled its frame
// and was waiting in WFI, where the floor does not hold
{
  const all = [...CLK.ticks_before, ...CLK.ticks_between], early = all.map((t, i) => [t, i]).slice(1).filter(([t, i]) => t[0] - all[i - 1][0] < V.minInstrs);
  const waiting = ([t]) => EV.machines.A.frames.some((f) => f.receive && f.leave && f.receive[1] < t[0] && t[0] < f.leave);
  claim(early.length === 1 && early.every(waiting), '早く来た刻みは 1 つで、ネットワークのスレッドが仕事を終えて待っている時だった（8 節）');
  X.idleTick = early.map(([t, i]) => `${i} つ目の刻みだけ、1 つ前の刻みから ${nf(t[0] - all[i - 1][0])} 命令で来ているのは、ネットワークのスレッドが仕事を終えて WFI で待っていたからだ。休んでいる CPU には ${nf(V.minInstrs)} 命令の下限が使われず、遅れていた刻みがすぐ来る。`).join('');
  X.floodDst = FX['flood.NOT_US'].match(/../g).join(':');
}

// ---- the parts the figures share ----
const tight = (k) => k.w < 540 || k.h < 470;
function cap(k, g, x, y, s, cls = 'nw-call', o = {}) { return k.text(x, y, s, cls, { parent: g, max: o.max || Math.max(40, k.w - x - 12), size: o.size || 13, anchor: o.anchor, opacity: o.opacity }); }
const THREAD = { ping: 'ping', compositor: 'コンポジタ', net: 'ネットワークのスレッド', idle: '空き（WFI）', sh: 'sh', terminal: 'Terminal', editor: 'Editor', shell: 'shell', automation: '自動操作' };
const THREAD_SHORT = { ping: 'ping', compositor: 'コンポジタ', net: 'ネット', idle: '空き', sh: 'sh', terminal: 'Term', editor: 'Editor' };
const BAND = { ping: 'nw-f-app', compositor: 'nw-f-os', net: 'nw-f-net', idle: 'nw-f-idle' };
const bandCls = (n) => BAND[n] || 'nw-f-other';
// the layer of each byte of a frame, from the code's offset tables
function layerOf(frame, i) {
  if (i < ETH_LEN) return 'eth';
  if (u16(frame.b, O.type) === FX['eth.TYPE_ARP']) return i < ETH_LEN + FX['arp.PACKET_LEN'] ? 'arp' : 'pad';
  if (i < ETH_LEN + IP_LEN) return 'ip';
  return 'icmp';
}
const LAYER_CLS = { eth: 'nw-f-eth', arp: 'nw-f-arp', pad: 'nw-f-pad', ip: 'nw-f-ip', icmp: 'nw-f-icmp' };
// a grid of byte cells: cols a row; cls(i) and shown(i) for each byte; returns the cell boxes
function grid(k, g, x, y, bytes, cols, cw, ch, o = {}) {
  const boxes = [];
  bytes.forEach((v, i) => {
    const bx = x + (i % cols) * cw, by = y + Math.floor(i / cols) * ch;
    boxes.push({ x: bx, y: by, w: cw, h: ch });
    const show = o.shown ? o.shown(i) : 1;
    if (show <= 0) { k.rect(bx + 0.5, by + 0.5, cw - 1, ch - 1, 'nw-row empty', 2, g); return; }
    k.rect(bx + 0.5, by + 0.5, cw - 1, ch - 1, `nw-cell ${o.cls ? o.cls(i) : ''}`, 2, g, { opacity: show < 1 ? show : null });
    if (cw >= 15) k.text(bx + cw / 2, by + ch / 2 + 4, h2(v), `nw-byte${o.dim && o.dim(i) ? ' dim' : ''}`, { parent: g, anchor: 'middle', size: Math.min(13, Math.max(11, cw * 0.48)), opacity: show < 1 ? show : null });
  });
  return boxes;
}
function legend(k, g, x, y, items, size = 11.5) {
  let xx = x;
  for (const [cls, label] of items) {
    k.rect(xx, y - 9, 11, 11, cls, 2, g);
    k.text(xx + 15, y, label, 'nw-small', { parent: g, size });
    xx += 15 + k.width(label, size) + 14;
  }
  return xx;
}
// a label on the panel's colour, so the lines it sits on do not run through it
function tag(k, g, x, y, s, cls, o = {}) {
  const size = Math.max(o.size || 12, k.minText || 0), w = k.width(s, size, /mono|hex/.test(cls)) + 8, anchor = o.anchor || 'start';
  const x0 = anchor === 'end' ? x - w + 4 : anchor === 'middle' ? x - w / 2 : x - 4;
  k.rect(x0, y - size, w, size + 6, 'nw-tagbg', 3, g, { opacity: o.opacity });
  return k.text(x, y, s, cls, { parent: g, size, anchor, opacity: o.opacity });
}
function envelope(k, g, x, y, w, h, label, cls = 'nw-env') {
  k.rect(x, y, w, h, cls, 3, g);
  k.path(`M${x},${y} L${x + w / 2},${y + h * 0.55} L${x + w},${y}`, 'nw-arrow dim', g);
  if (label) k.text(x + w / 2, y + h + 13, label, 'nw-small', { parent: g, anchor: 'middle', size: 11 });
}
const P = (u, a, b) => (REDUCED ? 1 : clamp((u - a) / (b - a), 0, 1));

// ---- the figures: one per section, drawn for what that section says ----
const FIGS = {
  // §1: two machines on a desk of the host, each card's jack on a cable to a UDP port; one frame crosses as one datagram
  wire(k, g, s, u) {
    if (s === 2) return FIGS.seq(k, g, u);
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    const gapX = T ? 14 : 44, mw = (W - gapX) / 2;
    const hostH = T ? 84 : Math.min(176, k.h * 0.25), cable = T ? 22 : 50, capH = T ? 0 : 34;
    const mh = Math.min(T ? 176 : 400, k.h - pad * 2 - hostH - cable - capH);
    const top = pad, appear = s === 0 ? P(u, 0, 0.35) : 1;
    const out = {};
    [['A', MAC_A, IP_A, 'nw-ma', pad], ['B', MAC_B, IP_B, 'nw-mb', pad + mw + gapX]].forEach(([name, mac, ip, cls, x]) => {
      const gg = k.g('', g, { opacity: appear });
      k.rect(x, top, mw, mh, cls, 12, gg);
      k.text(x + 12, top + (T ? 19 : 26), `MyComputer ${name}`, 'nw-h', { parent: gg, size: T ? 12.5 : 15, max: mw - 24 });
      // the OS's eth0: no address until net.init gives one
      const ipY = top + (T ? 40 : 58), ipOn = s === 0 ? P(u, 0.45, 0.9) : 1;
      if (ipOn > 0) k.text(x + 12, ipY, `eth0 ${ip}/${V.prefix}`, 'nw-hex on', { parent: gg, size: T ? 12 : 16, opacity: ipOn, max: mw - 24 });
      else k.text(x + 12, ipY, T ? 'eth0（IP なし）' : 'eth0（まだ IP アドレスが無い）', 'nw-small', { parent: gg, size: T ? 11 : 12.5 });
      // the software a frame passes through, from the program down to the driver
      const cw = mw - 24, chH = T ? 52 : 104, cx = x + 12, cy = top + mh - chH - (T ? 10 : 16);
      if (!T) {
        const layers = [['アプリ', name === 'A' ? 'ping' : '（なし）'], ['MyOS', 'net：ARP・IPv4・ICMP'], ['MyKernel', 'net_device：リング']];
        const ly0 = ipY + 22, lh = Math.min(46, (cy - ly0 - 22) / layers.length);
        layers.forEach(([who, what], j) => {
          const ly = ly0 + j * lh;
          k.rect(cx, ly, cw, lh - 8, 'nw-layer', 6, gg);
          k.text(cx + 10, ly + (lh - 8) / 2 + 4, who, 'nw-b', { parent: gg, size: 12 });
          k.text(cx + 82, ly + (lh - 8) / 2 + 4, what, 'nw-mono nw-small', { parent: gg, size: 11.5, max: cw - 90 });
        });
      }
      // the card: a chip near the bottom edge, its four registers as pins, a jack through the case
      k.rect(cx, cy, cw, chH, 'nw-chip', 6, gg);
      if (!T) ['CMD', 'STATUS', 'ADDR', 'LEN'].forEach((r, j) => {
        const px = cx + 12 + j * ((cw - 24) / 4);
        k.line(px + 10, cy, px + 10, cy - 8, 'nw-pin', gg);
        k.text(px, cy + 42, r, 'nw-mono nw-small', { parent: gg, size: 11, max: (cw - 24) / 4 - 4 });
      });
      k.text(cx + 10, cy + (T ? 17 : 22), T ? 'MyNet' : `MyNet カード（レジスタ ${V.regs} つ）`, 'nw-b', { parent: gg, size: T ? 11.5 : 13, max: cw - 20 });
      const head = mac.slice(0, -2), last = mac.slice(-2), ms = T ? 11 : 13, macY = cy + (T ? 38 : 82);
      if (!T) k.text(cx + 10, macY - 17, 'MAC アドレス', 'nw-lbl', { parent: gg, size: 11 });
      const hw = k.width(head, ms, true);
      k.text(cx + 10, macY, head, 'nw-mono', { parent: gg, size: ms });
      k.text(cx + 10 + hw, macY, last, `nw-mono nw-b${s === 0 ? ' nw-hex on' : ''}`, { parent: gg, size: ms });
      if (s === 0 && ipOn > 0 && ipOn < 1) k.arrow(cx + 10 + hw + 8, macY - ms - 2, x + 12 + k.width(`eth0 ${ip}`, T ? 12 : 16) * 0.92, ipY + 6, 'nw-arrow', gg);
      if (s === 0 && !T) k.text(x + mw - 12, ipY, `${last} → .${parseInt(last, 16)}`, 'nw-call', { parent: gg, anchor: 'end', size: 12.5, opacity: ipOn });
      const jx = cx + cw / 2;
      k.rect(jx - 10, top + mh - 6, 20, 12, 'nw-reg', 2, gg);
      out[name] = { x, cx, cw, cy, chH, jx };
    });
    // the host: a UDP port under each machine, a pipe between them, each card's capture beside it
    const hy = top + mh + cable, hg = k.g('', g, { opacity: appear });
    k.rect(pad, hy, W, hostH, 'nw-card', 10, hg);
    k.text(pad + 10, hy + (T ? 15 : 20), T ? 'ホスト' : `ホスト ${X.host}`, 'nw-h', { parent: hg, size: T ? 11 : 12.5, max: out.A.jx - pad - 30 });
    const pw = T ? 96 : 150, ph = T ? 22 : 32, py = hy + hostH * (T ? 0.55 : 0.46);
    const port = { A: out.A.jx - pw / 2, B: out.B.jx - pw / 2 };
    for (const name of ['A', 'B']) {
      k.line(out[name].jx, top + mh + 6, out[name].jx, py - ph / 2, `nw-wire${s === 1 ? ' on' : ''}`, hg);
      k.rect(port[name], py - ph / 2, pw, ph, 'nw-reg', 6, hg);
      k.text(out[name].jx, py + 5, `UDP :${name === 'A' ? V.portA : V.portB}`, 'nw-mono nw-b', { parent: hg, anchor: 'middle', size: T ? 11 : 13, max: pw - 8 });
    }
    const p0 = port.A + pw, p1 = port.B;
    k.line(p0, py, p1, py, `nw-wire${s === 1 ? ' on' : ''}`, hg);
    if (!T) k.text((p0 + p1) / 2, py - ph / 2 - 8, `make run-net では :${V.runPortA}・:${V.runPortB}`, 'nw-small', { parent: hg, anchor: 'middle', size: 11.5, max: p1 - p0 + 40 });
    const capFor = (name, x, n) => {
      if (T) return;
      const cy2 = hy + hostH - 42;
      k.path(`M${x},${cy2} h52 l10,10 v24 h-62 Z`, 'nw-card', hg);
      k.text(x + 5, cy2 + 23, `${name.toLowerCase()}.pcap`, 'nw-mono', { parent: hg, size: 11 });
      k.text(x + 70, cy2 + 23, n ? `+${n}` : 'キャプチャ', n ? 'nw-call' : 'nw-small', { parent: hg, size: n ? 13 : 11 });
    };
    if (s === 0) { capFor('A', port.A, 0); capFor('B', port.B, 0); }
    if (s === 1) {
      // the ARP request: bytes leave A's card down the cable, ride the pipe as one datagram, and climb into B's card
      const p = P(u, 0.02, 0.95), cells = 8, cs = T ? 6 : 9;
      const pos = (q) => {
        if (q < 0.3) { const t = q / 0.3; return [out.A.jx, k.lerp(out.A.cy + out.A.chH, py, t), 'bytes']; }
        if (q < 0.7) { const t = (q - 0.3) / 0.4; return [k.lerp(p0, p1, t), py, 'env']; }
        const t = (q - 0.7) / 0.3; return [out.B.jx, k.lerp(py, out.B.cy + out.B.chH, t), 'bytes'];
      };
      const [ex, ey, kind] = pos(p);
      if (kind === 'env') envelope(k, g, ex - (T ? 22 : 34), ey - (T ? 9 : 13), T ? 44 : 68, T ? 18 : 26, '');
      else for (let i = 0; i < cells; i++) k.rect(ex - (cells * cs) / 2 + i * cs, ey - cs, cs - 1, cs * 1.4, LAYER_CLS[layerOf(FARP, i)], 1, g);
      capFor('A', port.A, p > 0.28 ? 1 : 0); capFor('B', port.B, p > 0.72 ? 1 : 0);
    }
    if (!T) {
      const say = [`2 台のエミュレータ。MAC の最後のバイトが IP の最後の数になる（net.init）`, `フレーム ${FARP.len} バイトが、UDP のデータグラム 1 つになって渡る`][s];
      cap(k, g, pad, hy + hostH + 26, say, 'nw-call', { size: 13, max: W });
    }
  },
  // §1 step 4: the four frames on the host's clock
  seq(k, g, u) {
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    const xa = pad + (T ? 50 : 100), xb = pad + W - (T ? 22 : 60), y0 = pad + (T ? 50 : 56), y1 = k.h - pad - (T ? 14 : 40);
    const hi = Math.ceil((Math.max(...F.map((f) => f.got_ms)) + 1) / 5) * 5;
    const Y = (t) => y0 + (t / hi) * (y1 - y0);
    k.text(pad, pad + 12, T ? 'キャプチャの時刻（ms）' : '2 つのキャプチャに残った時刻（ms、A の最初のフレームから）', 'nw-h', { parent: g, size: T ? 12 : 13.5, max: W });
    [['A', xa, IP_A, 'nw-f-a'], ['B', xb, IP_B, 'nw-f-b']].forEach(([n, x, ip, cls]) => {
      k.rect(x - 5, y0 - 8, 10, y1 - y0 + 8, cls, 5, g, { opacity: 0.55 });
      k.text(x, y0 - 14, T ? n : `${n}  ${ip}`, 'nw-h', { parent: g, anchor: 'middle', size: T ? 12.5 : 13.5 });
    });
    for (let t = 0; t <= hi; t += 5) { k.line(pad + (T ? 26 : 44), Y(t), xa - 8, Y(t), 'nw-grid', g); k.text(pad + (T ? 22 : 40), Y(t) + 4, `${t}`, 'nw-axis-t', { parent: g, anchor: 'end', size: 11 }); }
    const NAMES = { arp_request: `ARP の要求：${IP_B} は誰か（全員へ）`, arp_reply: `ARP の返事：${IP_B} はここ`, echo_request: 'echo の要求', echo_reply: 'echo の返事' };
    const SHORT = { arp_request: 'ARP 要求', arp_reply: 'ARP 返事', echo_request: 'echo 要求', echo_reply: 'echo 返事' };
    F.forEach((f, j) => {
      const on = P(u, j * 0.2, j * 0.2 + 0.22);
      if (on <= 0) return;
      const fromX = f.from === 'A' ? xa + 6 : xb - 6, toX = f.from === 'A' ? xb - 6 : xa + 6;
      const ya = Y(f.sent_ms), yb = Y(f.got_ms);
      k.arrow(fromX, ya, k.lerp(fromX, toX, on), k.lerp(ya, yb, on), `nw-arrow ${f.from === 'A' ? 'a' : 'b'}`, g);
      const label = `${T ? SHORT[f.name] : NAMES[f.name]}（${f.len} B）`;
      k.text((xa + xb) / 2, Math.min(ya, yb) - 7, label, 'nw-b', { parent: g, anchor: 'middle', size: T ? 11 : 12.5, opacity: on, max: xb - xa - 10 });
      k.text((xa + xb) / 2, Math.max(ya, yb) + (T ? 14 : 17), `${f.from} が送った ${fix(f.sent_ms, 1)} ms`, 'nw-small', { parent: g, anchor: 'middle', size: 11, opacity: on });
    });
  },

  // §2: ping's record crosses into the kernel; the stack's tables and frame buffers fill as net.ping runs; then ping's
  // thread asks for the answer, gets Pending, is armed for NET and sleeps
  ask(k, g, s, u) {
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    let y = pad;
    const recH = T ? 40 : 66;
    k.rect(pad, y, W, recH, 'nw-ma', 8, g);
    k.text(pad + 10, y + (T ? 15 : 19), T ? `ping（pid ${PID}）の NetPingArgs` : `ping（A のプロセス、pid ${PID}）が書いた NetPingArgs`, 'nw-h', { parent: g, size: T ? 11.5 : 12.5, max: W - 20 });
    const fields = [['destination', X.dstHex], ['sequence', String(V.seq)], ['result_out', '答えの場所']], fw = (W - 20) / 3;
    fields.forEach(([n, v], j) => {
      const fx = pad + 10 + j * fw;
      if (!T) k.text(fx, y + 38, n, 'nw-mono nw-small', { parent: g, size: 11, max: fw - 8 });
      k.text(fx, y + (T ? 33 : 56), v, 'nw-hex', { parent: g, size: T ? 11 : 13, max: fw - 8 });
    });
    y += recH;
    const wallY = y + (T ? 16 : 30), down = s === 0 ? P(u, 0.15, 0.7) : 1;
    k.line(pad, wallY, pad + W, wallY, 'nw-mark ind', g, { 'stroke-dasharray': '6 4' });
    k.text(pad + W, wallY + (T ? 13 : 16), T ? 'カーネル' : 'ここから下はカーネル', 'nw-lbl', { parent: g, anchor: 'end', size: 11.5 });
    k.arrow(pad + W * 0.5, y + 3, pad + W * 0.5, k.lerp(y + 4, wallY + (T ? 10 : 16), down), 'nw-arrow', g);
    k.text(pad + W * 0.5 + 10, y + (T ? 12 : 18), `OS_CALL ${V.osCall}・NET_PING ${V.svcPing}`, 'nw-call', { parent: g, size: T ? 11 : 12.5, opacity: down });
    y = wallY + (T ? 20 : 30);
    if (s === 3 && T) { FIGS.sleep(k, g, u, y + 12); return; }   // the phone has room for the thread's story only
    // the three tables as net.ping leaves them
    const gap = T ? 6 : 12, tw = (W - 2 * gap) / 3, rows = T ? 4 : (s === 3 ? 4 : 8);
    const rh = T ? Math.min(18, (k.h - y - 48) / (rows + 1)) : 24;
    const ping = s >= 1 ? (s === 1 ? P(u, 0.6, 0.95) : 1) : 0, look = s >= 2 ? (s === 2 ? P(u, 0.02, 0.3) : 1) : 0, wait = s >= 2 ? (s === 2 ? P(u, 0.35, 0.6) : 1) : 0;
    const tables = [
      ['g_pings', 'ping の表', V.pings, (r) => (r === 0 && ping > 0 ? [`pid ${PID}・${V.seq}`, X.kSent] : null), ping],
      ['g_arp', 'ARP キャッシュ', V.arpEntries, () => null, look],
      ['g_waits', 'ARP 待ち', V.waits, (r) => (r === 0 && wait > 0 ? [IP_B, `+${V.arpRetry} 刻み`] : null), wait],
    ];
    tables.forEach(([name, ja, n, row, on], j) => {
      const tx = pad + j * (tw + gap);
      k.text(tx, y, T ? ja : `${ja}（${n}）`, 'nw-h', { parent: g, size: T ? 11 : 12.5, max: tw });
      if (!T) k.text(tx, y + 16, name, 'nw-mono nw-small', { parent: g, size: 11 });
      const ty = y + (T ? 6 : 24);
      for (let r = 0; r < Math.min(n, rows); r++) {
        const c = row(r), lit = c && on > 0;
        k.rect(tx, ty + r * rh, tw, rh - 3, lit ? 'nw-row on' : 'nw-row empty', 3, g, { opacity: lit ? 0.35 + 0.65 * on : null });
        if (lit) {
          k.text(tx + 5, ty + r * rh + rh / 2 + 3, c[0], 'nw-mono', { parent: g, size: 11, max: T ? tw - 8 : tw * 0.5 - 6, opacity: on });
          if (!T) k.text(tx + tw - 5, ty + r * rh + rh / 2 + 3, c[1], 'nw-hex on', { parent: g, anchor: 'end', size: 11, max: tw * 0.5 - 6, opacity: on });
        }
      }
      if (name === 'g_arp' && look > 0) {
        const ly = ty + Math.min(n, rows) * rh * look;
        k.line(tx - 2, ly, tx + tw + 2, ly, 'nw-mark blue', g);
        if (look >= 1) k.text(tx + tw / 2, ty + Math.min(n, rows) * rh + 14, T ? '無い ×' : `${IP_B} は無い ×`, 'nw-no', { parent: g, anchor: 'middle', size: 12, max: tw });
      }
    });
    y += (T ? 6 : 24) + Math.min(V.pings, rows) * rh + (T ? 22 : 34);
    if (s === 3) { FIGS.sleep(k, g, u, y); return; }
    // where the frames are: g_tx where net.ping builds the echo, the waiting slot it is copied to, g_arp_tx
    if (!T) {
      const strips = [['g_tx（送り用）', FECHO, 1, s >= 1 ? (s === 1 ? P(u, 0.05, 0.55) : 1) : 0, true],
        ['ARP 待ちの枠 0', FECHO, 1, wait, true], ['g_arp_tx', FARP, 1, s >= 2 ? (s === 2 ? P(u, 0.62, 0.85) : 1) : 0, false]];
      const lw = 118, cw = (W - lw) / Math.max(FECHO.len, FARP.len), sh = 16;
      k.text(pad, y, 'フレームの置き場（カーネルのメモリ）', 'nw-h', { parent: g, size: 12.5 });
      y += 12;
      strips.forEach(([label, fr, , on, blankHead], j) => {
        const sy = y + j * (sh + 14);
        k.text(pad, sy + 12, label, 'nw-mono nw-small', { parent: g, size: 11, max: lw - 6 });
        for (let i = 0; i < fr.len; i++) {
          const blank = blankHead && i < ETH_LEN;
          k.rect(pad + lw + i * cw, sy, Math.max(1, cw - 0.6), sh, blank ? 'nw-row empty' : LAYER_CLS[layerOf(fr, i)], 1, g, { opacity: on > 0 ? (blank ? 1 : on) : 0.12 });
        }
        if (j === 2 && on >= 1 && s === 2) k.text(pad + lw + fr.len * cw + 6, sy + 12, '→ カードへ', 'nw-call', { parent: g, size: 12 });
      });
      y += 3 * (sh + 14) + 2;
      if (s >= 1) k.text(pad + lw, y, `頭の ${ETH_LEN} バイトは空けておく（宛先の MAC がまだ分からない）`, 'nw-small', { parent: g, size: 11.5, max: W - lw });
      y += 24;
    }
    const say = [
      [`OS_CALL ${V.osCall} で NET_PING（${V.svcPing}）を頼む`, ''],
      [`echo を組み立てる（${nf(V.buildN)} 命令）`, `ping の表に pid ${PID}・番号 ${V.seq}・時計 ${X.kSent}`],
      [`ARP キャッシュは空：echo は待ち、ARP の要求が出る`, `net.ping 全体で ${nf(V.pingN)} 命令`],
    ][s];
    const cy = Math.min(y + 4, k.h - (T ? 24 : 36));
    cap(k, g, pad, cy, say[0], 'nw-call', { size: T ? 11.5 : 13 });
    if (say[1]) cap(k, g, pad, cy + (T ? 16 : 20), say[1], 'nw-small', { size: T ? 11 : 12 });
  },
  // §2 step 4: ping's thread from NET_PING to its sleep, one event a row, its state beside it; and the mark NET it
  // is armed with, so the reply's news cannot be missed
  sleep(k, g, u, y0) {
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    const evs = [
      { ms: ASK.net_ping_ms, what: `NET_PING（${V.svcPing}）を頼む`, then: 'run' },
      { ms: ASK.result0_ms, what: `NET_PING_RESULT（${V.svcResult}）→ Err(Pending)`, then: 'run' },
      { ms: ASK.arm_ms, what: T ? `arm：印 NET` : `arm：印 ProcessSignal::NET（${V.procNet}）を付ける`, then: 'run', arm: true },
      ...(ASK.preempted ? [
        { ms: ASK.preempted.out_ms, what: `${ASK.preempted.by_tick ? '刻みで ' : ''}CPU を${THREAD[ASK.preempted.to] || ASK.preempted.to}へ`, then: 'ready' },
        { ms: ASK.preempted.back_ms, what: 'CPU が戻る', then: 'run' }] : []),
      { ms: ASK.wait_ms, what: T ? 'sys_wait_notification' : 'sys_wait_notification（NET を待つ）', then: 'run' },
      { ms: ASK.sleep_ms, what: `眠る：CPU は${THREAD[ASK.sleep_to] || ASK.sleep_to}へ`, then: 'blocked' },
    ].sort((a, b) => a.ms - b.ms);
    const STATE = { run: ['動いている', 'nw-f-app'], ready: ['待つ（Runnable）', 'nw-f-os'], blocked: ['眠る（Blocked）', 'nw-row empty'] };
    const lh = T ? Math.min(21, (k.h - y0 - 46) / (evs.length + 1)) : clamp((k.h - y0 - 110) / (evs.length + 1), 24, 40), msW = T ? 52 : 70, bx = pad + msW + 8, bw = T ? 10 : 14;
    const tx = bx + bw + 10, armX = pad + W - (T ? 40 : 64), stX = T ? armX : armX - 118;
    k.text(pad, y0, T ? 'ping のスレッド（ms）' : 'ping のスレッドの状態（ms、最初のフレームが出た時を 0）', 'nw-h', { parent: g, size: T ? 11.5 : 12.5, max: armX - pad - 8 });
    k.text(armX + (T ? 20 : 32), y0, '印 NET', 'nw-lbl', { parent: g, anchor: 'middle', size: 11 });
    const top = y0 + (T ? 10 : 14);
    evs.forEach((e, j) => {
      const on = P(u, 0.04 + j * (0.8 / evs.length), 0.12 + j * (0.8 / evs.length));
      if (on <= 0) return;
      const ry = top + j * lh, last = j === evs.length - 1;
      // the state from this event to the next, as a bar beside the rows
      const stCls = STATE[e.then][1];
      k.rect(bx, ry + lh / 2, bw, last ? lh * 1.2 : lh, e.then === 'blocked' ? stCls : `nw-bar ${stCls}`, 2, g, { opacity: on });
      k.circle(bx + bw / 2, ry + lh / 2, 4, 'nw-dot read', g, { opacity: on });
      k.text(pad + msW, ry + lh / 2 + 4, fix(e.ms, 1), 'nw-hex', { parent: g, anchor: 'end', size: T ? 11 : 12, opacity: on });
      k.text(tx, ry + lh / 2 + 4, e.what, e.arm ? 'nw-call' : '', { parent: g, size: T ? 11 : 12.5, max: stX - tx - 8, opacity: on });
      // the mark: off until it is armed, then on for good
      const armed = evs.findIndex((x) => x.arm) <= j;
      k.rect(armX + (T ? 12 : 22), ry + lh / 2 - 6, 18, 12, `nw-bit${armed ? ' on' : ''}`, 3, g, { opacity: on });
    });
    // the state each event leaves the thread in, where it changes (no room for it on a phone)
    if (!T) {
      k.text(stX, y0, '状態', 'nw-lbl', { parent: g, size: 11 });
      evs.forEach((e, j) => {
        const on = P(u, 0.04 + j * (0.8 / evs.length), 0.12 + j * (0.8 / evs.length));
        if (on > 0 && (j === 0 || e.then !== evs[j - 1].then)) k.text(stX, top + j * lh + lh / 2 + 4, STATE[e.then][0], 'nw-small', { parent: g, size: 11.5, max: armX - stX - 6, opacity: on });
      });
    }
    const by = top + evs.length * lh + lh * 0.7 + (T ? 16 : 24);
    if (by < k.h - 4) cap(k, g, pad, by, T ? '印があるので、答えの知らせを取りこぼさない' : 'Pending の時に印を付けておくので、そのあとすぐ答えが出ても、知らせ（tell）を取りこぼさない', 'nw-call', { size: T ? 11 : 12.5, opacity: P(u, 0.85, 1) });
  },

  // §3: the ARP frames as forms: a row per field, its bytes, and what they say
  arp(k, g, s, u) {
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    if (s === 2) return FIGS.learn(k, g, u);
    const fr = s === 1 ? FREP : FARP, req = FARP;
    const meaning = (key, b) => {
      const opName = u16(b, O.op) === V.opReq ? '要求' : '返事';
      const who = (m) => (m === MAC_A ? 'A' : m === MAC_B ? 'B' : m === X.bcast ? '全員' : m === '00:00:00:00:00:00' ? '（空き）' : '');
      return { dst: who(macOf(b, O.dst)), src: who(macOf(b, O.src)), type: 'ARP', hrd: 'Ethernet', pro: 'IPv4', len: `${b[O.hln]}・${b[O.pln]}`, op: opName,
        sha: who(macOf(b, O.sha)), spa: ipOf(b, O.spa), tha: who(macOf(b, O.tha)), tpa: ipOf(b, O.tpa), pad: '0 で埋める' }[key];
    };
    const ROWS = [['dst', '宛先 MAC', O.dst, 6, 'eth'], ['src', '送り手 MAC', O.src, 6, 'eth'], ['type', '種類', O.type, 2, 'eth'],
      ['hrd', 'ハード', O.hrd, 2, 'arp'], ['pro', 'プロトコル', O.pro, 2, 'arp'], ['len', '長さ', O.hln, 2, 'arp'], ['op', '操作', O.op, 2, 'arp'],
      ['sha', '送り手 MAC', O.sha, 6, 'arp'], ['spa', '送り手 IP', O.spa, 4, 'arp'], ['tha', '相手 MAC', O.tha, 6, 'arp'], ['tpa', '相手 IP', O.tpa, 4, 'arp'],
      ['pad', '埋め草', ETH_LEN + FX['arp.PACKET_LEN'], fr.len - ETH_LEN - FX['arp.PACKET_LEN'], 'pad']];
    k.text(pad, pad + 12, s === 1 ? `B の返事（${fr.len} バイト）：B から A へ` : `A の要求（${fr.len} バイト）：A から全員へ`, 'nw-h', { parent: g, size: T ? 12 : 14, max: W });
    const top = pad + (T ? 22 : 34), rh = Math.min(T ? 20 : 42, (k.h - top - (T ? 24 : 60)) / ROWS.length);
    const lw = T ? 66 : 108, cw = T ? 19 : Math.min(36, (W - lw - 150) / 6), ch = rh - (T ? 3 : 6), mx = pad + lw + 6 * cw + (T ? 6 : 14);
    ROWS.forEach(([key, label, a, n, layer], j) => {
      const y = top + j * rh, show = s === 0 ? P(u, j * 0.065, j * 0.065 + 0.08) : 1;
      if (show <= 0) return;
      const gg = k.g('', g, { opacity: show });
      const cellDiff = (i) => s === 1 && fr.b[a + i] !== req.b[a + i];
      const differs = s === 1 && fr.b.slice(a, a + n).some((x, i) => x !== req.b[a + i]);
      if (key === 'eth' || j === 3) k.line(pad, y - 1, pad + W, y - 1, 'nw-grid', gg);
      k.text(pad, y + ch / 2 + 4, label, layer === 'eth' ? 'nw-small' : 'nw-lbl', { parent: gg, size: T ? 11 : 12, max: lw - 4 });
      if (key === 'pad') {
        k.rect(pad + lw, y, Math.min(6, n) * cw - 2, ch, 'nw-cell nw-f-pad', 2, gg);
        k.text(pad + lw + 6, y + ch / 2 + 4, `00 × ${n}`, 'nw-byte dim', { parent: gg, size: 11 });
      } else {
        for (let i = 0; i < n; i++) {
          k.rect(pad + lw + i * cw, y, cw - 2, ch, `nw-cell ${LAYER_CLS[layer]}${cellDiff(i) ? ' chg' : ''}`, 2, gg);
          k.text(pad + lw + i * cw + (cw - 2) / 2, y + ch / 2 + 4, h2(fr.b[a + i]), 'nw-byte', { parent: gg, anchor: 'middle', size: T ? 11 : 12.5 });
        }
      }
      const m = meaning(key, fr.b);
      if (m) k.text(mx, y + ch / 2 + 4, m, differs ? 'nw-chg' : 'nw-small', { parent: gg, size: T ? 11 : 12.5, max: pad + W - mx });
      if (s === 1 && !T && (key === 'tha' || key === 'tpa')) k.text(pad + W, y + ch / 2 + 4, '← 要求の送り手', 'nw-call', { parent: gg, anchor: 'end', size: 11.5 });
      if (s === 1 && !T && (key === 'sha' || key === 'spa')) k.text(pad + W, y + ch / 2 + 4, 'B が自分を書く', 'nw-call', { parent: gg, anchor: 'end', size: 11.5 });
    });
    const by = top + ROWS.length * rh + (T ? 10 : 22);
    if (by < k.h - 8) {
      if (s === 0) cap(k, g, pad, by, `${ETH_LEN} + ${FX['arp.PACKET_LEN']} = ${V.arpLen} バイトを、0 を ${V.padLen} バイト足して ${V.minFrameLen} に`, 'nw-call', { size: T ? 11 : 13 });
      else cap(k, g, pad, by, `紫の枠のバイトが要求と違う。B がこの ARP に使ったのは ${nf(V.arpN)} 命令`, 'nw-call', { size: T ? 11 : 13 });
    }
  },
  // §3 step 3: A learns 10.0.0.2's MAC address; the echo that waited gets its Ethernet header and leaves
  learn(k, g, u) {
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    const p1 = P(u, 0.02, 0.4), p2 = P(u, 0.4, 0.75), p3 = P(u, 0.75, 0.95);
    let y = pad + 12;
    k.text(pad, y, T ? 'A：返事の送り手を覚える' : 'A の receive_arp：返事の送り手を覚える（learn）', 'nw-h', { parent: g, size: T ? 12 : 13.5, max: W });
    y += T ? 12 : 18;
    const rows = T ? 3 : V.arpEntries, rh = T ? 20 : 26;
    for (let r = 0; r < rows; r++) {
      const lit = r === 0 && p1 > 0;
      k.rect(pad, y + r * rh, W, rh - 3, lit ? 'nw-row on' : 'nw-row empty', 3, g, { opacity: lit ? 0.35 + 0.65 * p1 : null });
      if (lit) {
        k.text(pad + 8, y + r * rh + rh / 2 + 3, `${IP_B} → ${MAC_B}`, 'nw-mono nw-b', { parent: g, size: T ? 11 : 12.5, max: W * 0.65, opacity: p1 });
        k.text(pad + W - 8, y + r * rh + rh / 2 + 3, T ? `${V.lifetimeS} 秒` : `${V.lifetimeS} 秒信じる（${nf(V.lifetime)} 刻み）`, 'nw-hex on', { parent: g, anchor: 'end', size: T ? 11 : 12, opacity: p1, max: W * 0.33 });
      }
    }
    y += rows * rh + (T ? 18 : 30);
    k.text(pad, y, T ? 'release_waiting：待っていた echo' : `release_waiting：ARP 待ちの枠 0 の echo（${FECHO.len} バイト）`, 'nw-h', { parent: g, size: T ? 12 : 13.5, max: W });
    y += T ? 8 : 14;
    // the waiting frame, its first 14 bytes blank until the header is written; then it leaves
    const cols = 14, cw = Math.min(T ? 25 : 40, W / cols), ch = T ? 18 : 26, gx = pad;
    const rowsShown = T ? 2 : Math.ceil(FECHO.len / cols);
    grid(k, g, gx, y, FECHO.b.slice(0, rowsShown * cols), cols, cw, ch, {
      cls: (i) => `${LAYER_CLS[layerOf(FECHO, i)]}${i < ETH_LEN && p2 > 0 ? ' hot' : ''}`, shown: (i) => (i < ETH_LEN ? (p2 > 0 ? p2 : 0) : 1),
    });
    const by = y + rowsShown * ch + (T ? 16 : 24);
    cap(k, g, pad, by, T ? `見出しに B の MAC を書く` : `頭の ${ETH_LEN} バイトに見出しを書く：宛先 ${MAC_B}、送り手 ${MAC_A}、種類 ${X.typeIp}`, 'nw-call', { size: T ? 11.5 : 12.5, opacity: p2 });
    cap(k, g, pad, by + (T ? 17 : 22), T ? `→ カードへ（${nf(V.relN)} 命令）` : `→ transmit_ip でカードへ。返事を読み始めてから ${nf(V.relN)} 命令`, 'nw-call teal', { size: T ? 11.5 : 12.5, opacity: p3 });
  },

  // §4: the driver writes three registers; the card copies the frame out of RAM, sends it, and says how it went
  card(k, g, s, u) {
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    let y = pad + 12;
    k.text(pad, y, T ? 'net_device.send：割り込みを止めて書く' : 'net_device.send：割り込みを止めて（irq.save_disable）から、レジスタに書く', 'nw-h', { parent: g, size: T ? 12 : 13.5, max: W });
    y += T ? 10 : 22;
    // the driver's three writes, on the left; the card's registers, on the right; an arrow for each write
    const regs = [['NET_ADDR', X.regAddr, X.arpTx, '送るバイトの番地'], ['NET_LEN', X.regLen, String(FARP.len), '長さ'],
      ['NET_CMD', X.regCmd, `${V.cmdTx}`, '送れ（TX）'], ['NET_STATUS', X.regStatus, null, '状態のビット']];
    const dw = T ? 0 : W * 0.36, rx = pad + (T ? 0 : dw + 40), rw = W - (rx - pad), rh = T ? 34 : 56, gap = T ? 4 : 12;
    if (!T) {
      k.rect(pad, y, dw, 3 * (rh + gap) - gap, 'nw-card', 8, g);
      k.text(pad + 10, y + 18, 'ドライバ（CPU）', 'nw-b', { parent: g, size: 12.5 });
      k.text(pad + 10, y + 3 * (rh + gap) + rh / 2 + 5, 'IE 0：割り込みは止めてある', 'nw-call', { parent: g, size: 12, max: dw - 10, opacity: s === 0 ? P(u, 0.02, 0.1) : 1 });
    }
    regs.forEach(([name, addr, value, what], j) => {
      const ry = y + j * (rh + gap), at = 0.12 + j * 0.24, writ = j < 3 ? (s === 0 ? P(u, at, at + 0.16) : 1) : 0;
      const statusOn = j === 3 && s === 1 && P(u, 0.7, 0.8) > 0, hot = (s === 0 && writ > 0 && writ < 1) || statusOn;
      k.rect(rx, ry, rw, rh, `nw-reg${hot ? ' hot' : ''}`, 6, g);
      k.text(rx + 10, ry + (T ? 14 : 22), T ? name : `${name}  ${addr}`, 'nw-mono nw-b', { parent: g, size: T ? 11 : 12.5, max: rw * 0.62 });
      if (!T) k.text(rx + 10, ry + 42, what, 'nw-small', { parent: g, size: 11.5, max: rw * 0.6 });
      // what take_error read: ERROR was never set in the run (the cards' reports: no refused command, no failed send)
      const val = j === 3 ? (statusOn ? `LINK_UP・ERROR ${V.cardErrors === 0 ? 0 : '?'}` : '') : writ > 0 ? value : '';
      if (val) k.text(rx + rw - 10, ry + rh / 2 + 5, val, `nw-hex${hot || j < 3 ? ' on' : ''}`, { parent: g, anchor: 'end', size: T ? 12 : 15, opacity: j < 3 ? writ : 1, max: rw * 0.42 });
      if (!T && j < 3) {
        const ly = ry + rh / 2;
        k.text(pad + 12, ly + 5, `${j + 1}. ${name} ← ${value}`, 'nw-mono', { parent: g, size: 11.5, max: dw - 20, opacity: 0.35 + 0.65 * writ });
        if (s === 0 && writ > 0 && writ < 1) k.arrow(pad + dw, ly, k.lerp(pad + dw, rx - 4, writ), ly, 'nw-arrow', g);
      }
    });
    y += 4 * (rh + gap) + (T ? 6 : 14);
    // RAM at the address written to NET_ADDR: the frame the card reads during the CMD write
    const cols = T ? 20 : 20, cw = W / cols, ch = T ? 13 : 22;
    const read = s === 1 ? P(u, 0.05, 0.45) : 0;
    k.text(pad, y + 4, T ? `RAM ${X.arpTx}` : `RAM ${X.arpTx}（g_arp_tx）：送る ${FARP.len} バイト`, 'nw-lbl', { parent: g, size: 11.5, max: W });
    grid(k, g, pad, y + 10, FARP.b, cols, cw, ch, { cls: (i) => `${LAYER_CLS[layerOf(FARP, i)]}${s === 1 && i < read * FARP.len ? ' hot' : ''}` });
    y += 10 + Math.ceil(FARP.len / cols) * ch + (T ? 10 : 22);
    if (s === 0) {
      cap(k, g, pad, y + 4, T ? '3 つ目の書き込みの中で、カードは送り終える' : 'ADDR・LEN・CMD の順。CMD を書き終えた時には、もう送ってある', 'nw-call', { size: T ? 11.5 : 13 });
      return;
    }
    // the datagram leaves for B's port, the capture gets its record; then ERROR is looked at
    const q = P(u, 0.45, 0.75), ew = T ? 40 : 60, eh = T ? 16 : 24;
    envelope(k, g, k.lerp(pad, pad + W * 0.55 - ew, q), y, ew, eh, '');
    k.text(pad + W, y + eh / 2 + 4, `UDP → ${X.host}:${V.portB}`, 'nw-mono', { parent: g, anchor: 'end', size: T ? 11 : 12.5, opacity: q });
    if (!T) k.text(pad + W, y + eh / 2 + 24, 'a.pcap に 1 件', 'nw-call', { parent: g, anchor: 'end', size: 12, opacity: P(u, 0.7, 0.8) });
    cap(k, g, pad, y + eh + (T ? 16 : 40), T ? 'take_error：ERROR 0 → 受け取った' : 'take_error が NET_STATUS の ERROR を見る：0 なら受け取った（1 なら数えて false）', 'nw-call', { size: T ? 11.5 : 12.5, opacity: P(u, 0.75, 0.95) });
  },

  // §5: a frame reaches B: the card's FIFO, the interrupt's cause bit, the ring; who had each CPU; the thread's loop
  arrive(k, g, s, u) {
    if (s === 4) return FIGS.flood(k, g, u);
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    let y = pad + 12;
    // the card's FIFO: a strip of 32, the head on the left
    const fifoLabel = `← echo ${FECHO.len} B`, fifoN = V.fifo, fc = Math.min(T ? 10 : 19, (W - (T ? 0 : k.width(fifoLabel, 12) + 14)) / fifoN), fh = T ? 14 : 22;
    k.text(pad, y, T ? `カードの FIFO（${fifoN}）` : `B のカードの FIFO（${fifoN} 枚まで、左が先頭）`, 'nw-h', { parent: g, size: T ? 11.5 : 13 });
    y += T ? 6 : 10;
    const inFifo = s === 0 ? P(u, 0.05, 0.35) : s === 1 ? 1 - P(u, 0.2, 0.55) : 0;
    for (let i = 0; i < fifoN; i++) k.rect(pad + i * fc, y, fc - 1.5, fh, `nw-fifo${i === 0 && inFifo > 0 ? ' full' : ''}`, 2, g, { opacity: i === 0 && inFifo > 0 ? 0.3 + 0.7 * inFifo : null });
    if (s === 0 && !T) k.text(pad + fifoN * fc + 8, y + fh - 5, fifoLabel, 'nw-call', { parent: g, size: 12, opacity: inFifo });
    y += fh + (T ? 16 : 34);
    // the ring: 16 slots around a circle
    const rr = T ? Math.min(52, (k.h - y - 70) / 2) : Math.min(112, (k.h - y - 250) / 2, W * 0.2), rcx = pad + (T ? W * 0.3 : W * 0.32), rcy = y + rr + (T ? 8 : 34);
    if (!T) k.text(pad, y - 8, `カーネルのリング（${V.slots} 枠）`, 'nw-h', { parent: g, size: 13 });
    const moved = s === 1 ? P(u, 0.35, 0.75) : s > 1 ? 1 : 0, popped = s === 3 ? P(u, 0.45, 0.6) : 0;
    const sw = T ? 15 : 26, sh = T ? 10 : 16;
    for (let i = 0; i < V.slots; i++) {
      const a = -Math.PI / 2 + (i / V.slots) * 2 * Math.PI, x = rcx + Math.cos(a) * rr, yy = rcy + Math.sin(a) * rr;
      const cls = i === SLOT_ECHO && moved > 0 && popped < 1 ? 'nw-slot full' : i === SLOT_ARP || (i === SLOT_ECHO && popped >= 1) ? 'nw-slot kept' : 'nw-slot';
      k.put('rect', { x: x - sw / 2, y: yy - sh / 2, width: sw, height: sh, rx: 3, class: cls, transform: `rotate(${(a * 180) / Math.PI + 90} ${x} ${yy})` }, g);
      const lr = rr + sh + (T ? 6 : 10);
      if (!T || i === SLOT_ARP || i === SLOT_ECHO) k.text(rcx + Math.cos(a) * lr, rcy + Math.sin(a) * lr + 4, String(i), i === SLOT_ARP || i === SLOT_ECHO ? 'nw-b' : 'nw-small', { parent: g, anchor: 'middle', size: 11 });
    }
    const head = s === 3 && popped >= 1 ? RING.B.head : SLOT_ECHO, count = s >= 1 && moved > 0 && !(s === 3 && popped >= 1) ? 1 : 0;
    k.text(rcx, rcy - 2, `head ${head}`, 'nw-mono nw-b', { parent: g, anchor: 'middle', size: T ? 11 : 13 });
    k.text(rcx, rcy + (T ? 13 : 17), `count ${count}`, 'nw-mono nw-b', { parent: g, anchor: 'middle', size: T ? 11 : 13 });
    if (s === 1 && moved > 0 && moved < 1) {
      const a = -Math.PI / 2 + (SLOT_ECHO / V.slots) * 2 * Math.PI;
      k.arrow(pad + fc / 2, y - (T ? 16 : 34) + 2, k.lerp(pad + fc / 2, rcx + Math.cos(a) * rr, moved), k.lerp(y - (T ? 16 : 34) + fh, rcy + Math.sin(a) * rr - sh, moved), 'nw-arrow', g);
    }
    // beside the ring: what this step adds
    const sx = T ? rcx + rr + 26 : rcx + rr + 50, sw2 = pad + W - sx;
    if (s === 0) {
      const bits = 11, cw = Math.min(T ? 14 : 22, sw2 / bits);
      k.text(sx, rcy - (T ? 26 : 46), T ? 'IRQ_CAUSE' : 'IRQ_CAUSE（割り込みの理由の語）', 'nw-h', { parent: g, size: T ? 11 : 12.5, max: sw2 });
      for (let b = bits - 1; b >= 0; b--) {
        const x = sx + (bits - 1 - b) * cw, on = b === V.irqBit && P(u, 0.4, 0.6) > 0;
        k.rect(x, rcy - (T ? 18 : 32), cw - 2, T ? 18 : 26, `nw-bit${on ? ' on' : ''}`, 3, g);
        k.text(x + (cw - 2) / 2, rcy - (T ? 5 : 14), on ? '1' : '0', on ? 'on-strong' : 'nw-small', { parent: g, anchor: 'middle', size: 11 });
      }
      k.text(sx, rcy + (T ? 16 : 22), `ビット ${V.irqBit} = ${V.irqMask}`, 'nw-call', { parent: g, size: T ? 11.5 : 13, opacity: P(u, 0.5, 0.8), max: sw2 });
      if (!T) k.text(sx, rcy + 44, 'ネットワーク', 'nw-small', { parent: g, size: 12, opacity: P(u, 0.5, 0.8) });
    }
    if (s === 1) {
      k.text(sx, rcy - (T ? 10 : 20), T ? `drain_hw` : `drain_hw：CMD ${V.cmdRx}（受けろ）`, 'nw-call', { parent: g, size: T ? 11.5 : 13, max: sw2 });
      k.text(sx, rcy + (T ? 6 : 4), `→ 枠 ${SLOT_ECHO}（${nf(V.drainN)} 命令）`, 'nw-hex', { parent: g, size: T ? 11 : 12.5, max: sw2 });
      if (!T) k.text(sx, rcy + 28, `枠 ${SLOT_ARP}：ARP の要求が残っている`, 'nw-small', { parent: g, size: 11.5, max: sw2 });
    }
    if (s === 3) {
      const loop = [['arm NET', 0.02], [`receive（最大 ${V.framesPerPass}）`, 0.15], ['pop：head を進める', 0.45], ['drain_hw：カードに残りは？', 0.6], ['run_timers', 0.75], ['空なら await', 0.88]];
      const lh = T ? 15 : 24;
      loop.forEach(([label, when], j) => {
        const on = P(u, when, when + 0.1);
        k.text(sx, rcy - rr * 0.6 + j * lh, `${on > 0 && on < 1 ? '▶ ' : ''}${label}`, on > 0 && on < 1 ? 'nw-call' : 'nw-mono', { parent: g, size: T ? 11 : 12, max: sw2, opacity: 0.35 + 0.65 * Math.min(1, on * 2) });
      });
    }
    // under the ring: B's CPU, instruction by instruction, from the echo's interrupt to the thread's sleep
    const by = rcy + rr + sh + (T ? 18 : 44);
    if (s === 2) {
      const lanes = [['B', ECHO_B], ['A', ECHO_A]];
      const span = Math.max(ECHO_A.switch - ECHO_A.irq, ECHO_B.leave - ECHO_B.irq) * 1.04, lw = T ? 18 : 26, x0 = pad + lw, xw = W - lw;
      const Xi = (n) => x0 + (n / span) * xw, lh = T ? 16 : 22;
      if (!T) k.text(x0, by - 10, '割り込み（青い線）から、ネットワークのスレッド（水色）まで', 'nw-small', { parent: g, size: 11.5 });
      lanes.forEach(([m, fr], j) => {
        const ly = by + j * (lh + (T ? 26 : 38)), p = P(u, 0.05 + 0.4 * j, 0.45 + 0.4 * j), wait = fr.switch - fr.irq;
        k.text(pad, ly + lh / 2 + 4, m, 'nw-h', { parent: g, size: 13 });
        k.rect(x0, ly, Math.max(2, (Xi(wait) - x0) * p), lh, bandCls(fr.owner === 'idle' ? 'idle' : fr.owner), 2, g);
        if (p >= 1) k.rect(Xi(wait), ly, Math.max(2, Math.min(Xi(span) - Xi(wait), Xi(fr.receive[1] - fr.irq) - Xi(wait))), lh, 'nw-f-net', 2, g);
        k.line(x0, ly - 4, x0, ly + lh + 4, 'nw-mark blue', g);
        const label = fr.reason === 'tick' ? `${THREAD[fr.owner] || fr.owner}が動いていた：刻みまで ${nf(wait)} 命令` : `空き：${nf(wait)} 命令でスレッドへ`;
        k.text(x0, ly + lh + (T ? 13 : 17), label, fr.reason === 'tick' ? 'nw-wait' : 'nw-call teal', { parent: g, size: T ? 11 : 12, opacity: p, max: xw });
      });
      return;
    }
    if (T) return;
    // a ruler of B's instructions for the echo: the interrupt, drain_hw, the switch, receive, the send, the sleep.
    // The part inside the interrupt is short, so the ruler is drawn larger up to receive's start (the dashed line).
    const fr = ECHO_B, span = fr.leave - fr.irq, cut = fr.receive[0] - fr.irq, x0 = pad, w1 = W * 0.36, w2 = W - w1;
    const Xi = (n) => (n <= cut ? x0 + (n / cut) * w1 : x0 + w1 + ((n - cut) / (span - cut)) * w2), ry = by + 6, rh2 = 26;
    k.text(pad, by - 10, `B の CPU：echo の割り込みから、スレッドが眠るまで ${nf(span)} 命令`, 'nw-h', { parent: g, size: 12.5, max: W });
    const segs = [['割り込み', 0, fr.drain[0] - fr.irq, 'nw-f-os'], ['drain_hw', fr.drain[0] - fr.irq, fr.drain[1] - fr.irq, 'nw-f-b'],
      ['知らせ・切り替え', fr.drain[1] - fr.irq, fr.switch - fr.irq, 'nw-f-os'], ['スレッド', fr.switch - fr.irq, fr.receive[0] - fr.irq, 'nw-f-net'],
      ['receive', fr.receive[0] - fr.irq, fr.receive[1] - fr.irq, 'nw-f-net'], ['pop・タイマー・眠る', fr.receive[1] - fr.irq, span, 'nw-f-other']];
    const focus = [[0], [1], [2], [4, 5]][s] || [];
    segs.forEach(([label, a, b, cls], j) => {
      const xa = Xi(a), xb = Xi(b), on = focus.includes(j);
      k.rect(xa, ry, Math.max(1.5, xb - xa), rh2, cls, 1, g, { opacity: on ? 1 : 0.35 });
      if (xb - xa > k.width(label, 11) + 8) k.text((xa + xb) / 2, ry + rh2 / 2 + 4, label, 'nw-onfill', { parent: g, anchor: 'middle', size: 11, opacity: on ? 1 : 0.55 });
    });
    k.line(Xi(cut), ry - 8, Xi(cut), ry + rh2 + 8, 'nw-grid', g, { 'stroke-dasharray': '3 3' });
    const marks = [[0, '0'], [fr.drain[1] - fr.irq, nf(fr.drain[1] - fr.irq)], [fr.switch - fr.irq, nf(fr.switch - fr.irq)], [cut, nf(cut)],
      [fr.send[0] - fr.irq, `送る ${nf(fr.send[0] - fr.irq)}`], [span, nf(span)]];
    marks.forEach(([n, label], j) => {
      const x = Xi(n), w = k.width(label, 11, true), anchor = x - w / 2 < pad ? 'start' : x + w / 2 > pad + W ? 'end' : 'middle';
      k.line(x, ry + rh2, x, ry + rh2 + 5, 'nw-mark', g);
      k.text(anchor === 'start' ? pad : anchor === 'end' ? pad + W : x, ry + rh2 + 18 + (j % 2) * 15, label, 'nw-mono', { parent: g, anchor, size: 11 });
    });
  },
  // §5 step 5: the kernel's tick count through a flood: as built (it keeps going), then with the old drain_hw (it stops)
  flood(k, g, u) {
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    const grows = { built: P(u, 0.04, 0.42), old: P(u, 0.5, 0.88) };
    const runs = [['built', FB, 'new', '今の作り'], ['old', FO, 'old', '修正前の drain_hw']].filter((r) => r[1].samples);
    const all = runs.flatMap((r) => r[1].samples);
    const tMax = Math.max(...all.map((x) => x[0])), vMin = Math.min(...all.map((x) => x[1])), vMax = Math.max(...all.map((x) => x[1]));
    const x0 = pad + (T ? 40 : 56), x1 = pad + W - 8, y0 = pad + (T ? 30 : 48), y1 = k.h - pad - (T ? 62 : 104);
    const Xs = (t) => x0 + (t / tMax) * (x1 - x0), Ys = (v) => y1 - ((v - vMin) / (vMax - vMin)) * (y1 - y0);
    k.text(pad, pad + 12, T ? '刻みの数（g_irq_count）' : 'カーネルの刻みの数（g_irq_count）を、洪水の前・最中・後に読んだ', 'nw-h', { parent: g, size: T ? 12 : 13.5, max: W });
    const fl = phase(FB, 'flood');
    if (fl.length) {
      const fa = Xs(fl[0][0]), fb = Xs(fl[fl.length - 1][0]);
      k.rect(fa, y0, fb - fa, y1 - y0, 'nw-flood', 0, g);
      k.text((fa + fb) / 2, y0 + 14, T ? '洪水' : `洪水：1 秒に約 ${V.floodRateMan} 万フレーム`, 'nw-lbl', { parent: g, anchor: 'middle', size: T ? 11 : 12, max: fb - fa });
    }
    k.line(x0, y1, x1, y1, 'axis', g);
    for (let t = 0; t <= tMax; t += 2) { k.line(Xs(t), y1, Xs(t), y1 + 4, 'axis', g); k.text(Xs(t), y1 + 16, `${t}`, 'nw-axis-t', { parent: g, anchor: 'middle', size: 11 }); }
    k.text(x1, y1 + 30, '秒', 'nw-axis-t', { parent: g, anchor: 'end', size: 11 });
    const step = (vMax - vMin) > 6000 ? 2000 : 1000;
    for (let v = Math.ceil(vMin / step) * step; v <= vMax; v += step) { k.line(x0 - 4, Ys(v), x0, Ys(v), 'axis', g); k.text(x0 - 7, Ys(v) + 4, nf(v), 'nw-axis-t', { parent: g, anchor: 'end', size: 11 }); }
    runs.forEach(([key, run, cls, label]) => {
      const grow = grows[key];
      const pts = run.samples.filter((x) => x[0] <= grow * tMax + 1e-9);
      if (pts.length < 2) return;
      k.path(pts.map((p, i) => `${i ? 'L' : 'M'}${Xs(p[0]).toFixed(1)},${Ys(p[1]).toFixed(1)}`).join(' '), `nw-line ${cls}`, g);
      for (const p of pts) k.circle(Xs(p[0]), Ys(p[1]), 2.6, `nw-dot ${cls}`, g);
      // the label beside the run's flood stretch
      const inFlood = run.samples.filter((x) => x[2] === 'flood');
      const mid = inFlood[Math.floor(inFlood.length / 2)];
      if (mid && grow >= 0.7) tag(k, g, Xs(mid[0]), Ys(mid[1]) + (key === 'old' ? 24 : -12), key === 'old' ? `${label}：止まった` : `${label}：1 秒に ${nf(V.ticksFlood)}`, cls === 'new' ? 'nw-call teal' : 'nw-no', { anchor: 'middle', size: T ? 11 : 12.5 });
    });
    // under the plot: what each run showed, in the order they are drawn
    const ny = y1 + (T ? 34 : 50), lh = T ? 15 : 21, ob = grows.old;
    cap(k, g, pad, ny, T ? `今：ip は ${V.ipDuring} 秒で終わった` : `今の作り：洪水の最中に打った ip は ${V.ipDuring} 秒で終わり、手放した ${nf(V.stackRx)} フレームはすべてスタックが読んだ`, 'nw-call teal', { size: T ? 11.5 : 12.5, opacity: P(u, 0.3, 0.42) });
    cap(k, g, pad, ny + lh, T ? `修正前：${V.oldStuckS} 秒、刻みが止まった` : `修正前：${V.oldStuckS} 秒のあいだ刻みが進まない。スタックに届いたのは ${nf(V.oldStackRx)} フレーム`, 'nw-no', { size: T ? 11.5 : 12.5, opacity: P(u, 0.78, 0.9) });
    // the old kernel's jump when the flood ended: the timer's interrupt brought the count up to the clock
    if (oldJump && V.oldJump > 0 && ob >= 1) {
      const af = phase(FO, 'after')[0], on = P(u, 0.9, 0.98);
      const yj = (Ys(oldJump[0]) + Ys(oldJump[1])) / 2;
      tag(k, g, Xs(af[0]) + 6, yj + 4, `+${nf(V.oldJump)}`, 'nw-no', { size: 11.5, opacity: on });
      if (!T) cap(k, g, pad, ny + 2 * lh, `洪水が止むと、カーネルは数をタイマーの時計に合わせた（catch_up_ticks で +${nf(V.oldJump)}）`, 'nw-small', { size: 12, opacity: on });
    }
  },

  // §6: the echo request in its ring slot, each layer read through a narrower view
  peel(k, g, s, u) {
    if (s === 3) return FIGS.checksum(k, g, u);
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    const cols = 14, bw = T ? 0 : 64, cw = Math.min(T ? 25 : 40, (W - bw) / cols), ch = T ? 20 : Math.min(30, cw * 0.78), gx = pad + bw, gy = pad + (T ? 22 : 30);
    const views = [[0, FECHO.len, 'frame'], [ETH_LEN, FECHO.len - ETH_LEN, 'payload'], [ETH_LEN + IP_LEN, V.icmpLen, 'message'], [O.data, V.pingData, 'data']];
    const v = views[s], vNext = views[s + 1];
    const read = (i) => (s === 0 ? i < ETH_LEN : s === 1 ? i >= ETH_LEN && i < ETH_LEN + IP_LEN : i >= ETH_LEN + IP_LEN && i < O.data);
    k.text(pad, pad + 10, T ? `枠 ${SLOT_ECHO}：${X.slotAddr}〜` : `B のリングの枠 ${SLOT_ECHO}：${X.slotAddr} から ${FECHO.len} バイト`, 'nw-h', { parent: g, size: T ? 12 : 13.5, max: W });
    const boxes = grid(k, g, gx, gy, FECHO.b, cols, cw, ch, { cls: (i) => `${LAYER_CLS[layerOf(FECHO, i)]}${i < v[0] || i >= v[0] + v[1] ? ' off' : ''}${read(i) ? ' hot' : ''}` });
    // the layers as nested brackets on the left
    if (!T) {
      const L4 = [['Ethernet', 0, FECHO.len], ['IPv4', ETH_LEN, FECHO.len], ['ICMP', ETH_LEN + IP_LEN, FECHO.len], ['データ', O.data, FECHO.len]];
      L4.forEach(([name, a, b], j) => {
        const ya = boxes[a].y, yb = boxes[b - 1].y + ch, x = pad + j * 14;
        const on = j <= s;
        k.path(`M${x + 8},${ya + 2} h-4 V${yb - 2} h4`, on ? 'nw-mark blue' : 'nw-grid', g);
        if (j === s) k.text(x + 10, ya - 4, name, 'nw-call', { parent: g, size: 11 });
      });
    }
    const outline = (a, n, cls) => {
      const first = boxes[a], last = boxes[a + n - 1];
      for (let ry = first.y; ry <= last.y + 0.1; ry += ch) {
        const xa = ry === first.y ? first.x : gx, xb = ry === last.y ? last.x + last.w : gx + cols * cw;
        k.rect(xa, ry, xb - xa, ch, cls, 3, g);
      }
    };
    outline(v[0], v[1], 'nw-view');
    const after = vNext ? P(u, 0.6, 0.95) : 0;
    if (vNext && after > 0) outline(vNext[0], vNext[1], 'nw-view teal');
    const by = gy + Math.ceil(FECHO.len / cols) * ch + (T ? 14 : 24);
    k.text(pad, by, `Bytes { ${HX(RING.B.at.g_slots + SLOT_ECHO * SLOT_STRIDE + v[0], 8)}, ${v[1]} }`, 'nw-mono', { parent: g, size: T ? 11 : 12.5, max: W });
    if (vNext && after > 0) k.text(pad, by + (T ? 15 : 20), `→ ${vNext[2]}：+${vNext[0] - v[0]} から ${vNext[1]} バイト`, 'nw-mono nw-hex on', { parent: g, size: T ? 11 : 12.5, opacity: after, max: W });
    const checks = [
      [`長さ ${FECHO.len} ≥ ${ETH_LEN}`, `種類 ${X.typeIp}（IPv4）`, T ? '宛先の MAC は自分' : `宛先 ${macOf(FECHO.b, O.dst)}：自分`, T ? '送り手は自分でない' : `送り手 ${macOf(FECHO.b, O.src)}：自分でない`],
      [`版 ${V.version}・IHL ${V.ihl}`, `検査和 ${X.ipSum}：足すと 0`, `全体 ${V.ipLen} ≤ ${FECHO.len - ETH_LEN}`, '断片でない', `宛先 ${ipOf(FECHO.b, O.ipdst)}：自分`, `送り手 ${ipOf(FECHO.b, O.ipsrc)}：1 台の機械の番地`],
      [`検査和 ${HX(u16(FECHO.b, O.isum))}：${V.icmpLen} バイトで 0`, `Type ${V.typeReq}・Code ${V.code0}：echo の要求`, `識別子 ${V.ident}・順番 ${V.seq}`],
    ][s];
    const cy = by + (T ? 30 : 46), lh = T ? 16 : 22, shownN = REDUCED ? checks.length : Math.ceil(P(u, 0.05, 0.55) * checks.length);
    const two = checks.length > 3, colW = two ? W / 2 : W;
    checks.forEach((text, j) => {
      if (j >= shownN) return;
      const x = pad + (two ? (j % 2) * colW : 0), yy = cy + (two ? Math.floor(j / 2) : j) * lh;
      k.text(x, yy, '✓', 'nw-ok', { parent: g, size: 12 });
      k.text(x + 16, yy, text, 'nw-small', { parent: g, size: T ? 11 : 12, max: colW - 22 });
    });
    const n = [V.ethN, V.ipN, V.icmpN][s];
    cap(k, g, pad, Math.min(k.h - 6, cy + (two ? Math.ceil(checks.length / 2) : checks.length) * lh + (T ? 4 : 14)), `${['Ethernet', 'IPv4', 'ICMP'][s]} の段：${nf(n)} 命令`, 'nw-call', { size: T ? 11.5 : 13 });
  },
  // §6 step 4: the IPv4 header's words added as checksum.add adds them, then the ICMP message's, whose sum carries
  checksum(k, g, u) {
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    k.text(pad, pad + 12, T ? `検査和：IPv4 ${V.ipWords} 語と ICMP ${V.icmpWords} 語` : `B が受けた echo の検査和：IPv4 の見出し ${V.ipWords} 語と ICMP の ${V.icmpWords} 語を、checksum.add の順に足す`, 'nw-h', { parent: g, size: T ? 12 : 13.5, max: W });
    const pIp = P(u, 0.02, 0.4), pIcmp = P(u, 0.48, 0.88);
    // the running sum as bars, one a word; a word whose sum went over 16 bits wears its +1
    const bars = (steps, x, y, w, h, shown, field) => {
      const bw = w / steps.length;
      k.line(x, y + h, x + w, y + h, 'axis', g);
      k.line(x, y, x + w, y, 'nw-grid', g, { 'stroke-dasharray': '3 3' });
      k.text(x + w, y - 4, '0xFFFF', 'nw-axis-t', { parent: g, anchor: 'end', size: 11 });
      steps.forEach((r, j) => {
        if (j >= shown) return;
        const bh = Math.max(1, (r.t / 0xFFFF) * h);
        k.rect(x + j * bw + 1, y + h - bh, Math.max(1, bw - 2), bh, `nw-bar ${j === field ? 'nw-f-sumfield' : 'nw-f-ip'}`, 1, g);
        if (r.carry) {
          k.rect(x + j * bw + 0.5, y + h - bh - 0.5, Math.max(1, bw - 1), bh + 1, 'nw-carry', 1, g);
          k.text(x + j * bw + bw / 2, y + h - bh - 5, '+1', 'nw-call teal', { parent: g, anchor: 'middle', size: 11 });
        }
      });
    };
    let y = pad + (T ? 34 : 44);
    if (!T) {
      // IPv4: each word and the sum so far, as a table
      const rows = SUM.length, lh = Math.min(24, (k.h * 0.42 - y) / rows), shownN = REDUCED ? rows : Math.ceil(pIp * rows);
      const c1 = 120, c2 = 150, barX = pad + c1 + c2, barW = W - c1 - c2 - 130;
      k.text(pad + 4, y - 4, 'IPv4 の語', 'nw-small', { parent: g, size: 11 });
      k.text(pad + c1, y - 4, 'ここまでの和', 'nw-small', { parent: g, size: 11 });
      SUM.forEach((r, j) => {
        if (j >= shownN) return;
        const yy = y + j * lh, isSum = ETH_LEN + 2 * j === O.ipsum;
        k.rect(pad - 4, yy, W + 8, lh - 3, isSum ? 'nw-row on' : 'nw-row', 3, g);
        k.text(pad + 4, yy + lh / 2 + 3, HX(r.w), `nw-mono${isSum ? ' nw-b' : ''}`, { parent: g, size: 12 });
        k.text(pad + c1, yy + lh / 2 + 3, HX(r.t), 'nw-hex', { parent: g, size: 12 });
        k.rect(barX, yy + 5, Math.max(1, (r.t / 0xFFFF) * barW), lh - 13, 'nw-f-ip', 2, g);
        if (isSum) k.text(pad + W, yy + lh / 2 + 3, '← 検査和の欄', 'nw-small', { parent: g, anchor: 'end', size: 11 });
      });
      y += rows * lh + 22;
    } else {
      bars(SUM, pad, y + 14, W * 0.32, 62, REDUCED ? SUM.length : Math.ceil(pIp * SUM.length), (O.ipsum - ETH_LEN) / 2);
      k.text(pad, y, `IPv4 ${V.ipWords} 語`, 'nw-small', { parent: g, size: 11 });
    }
    const ipSay = `IPv4：和 ${X.allOnes} → 反転 → ${HX(ipCheck)}。あふれは 0 回`;
    if (!T) { cap(k, g, pad, y, ipSay, 'nw-call', { size: 13, opacity: P(u, 0.38, 0.46) }); y += 40; }
    // ICMP: 32 words, the running sum climbing and coming back down by 0xFFFF where it carried
    const ix = T ? pad + W * 0.38 : pad, iw = T ? W * 0.62 : W, iy = T ? pad + 48 : y + 16, ih = T ? 62 : Math.min(150, k.h - y - 110);
    k.text(ix, T ? pad + 34 : y, T ? `ICMP ${V.icmpWords} 語` : `ICMP の ${V.icmpWords} 語：棒はここまでの和。+1 は、16 ビットをあふれた 1 を下の桁へ戻したところ`, 'nw-small', { parent: g, size: T ? 11 : 12, max: iw });
    bars(ISUM, ix, iy, iw, ih, REDUCED ? ISUM.length : Math.ceil(pIcmp * ISUM.length), (O.isum - ETH_LEN - IP_LEN) / 2);
    if (!T) k.text(ix + ((O.isum - ETH_LEN - IP_LEN) / 2 + 0.5) * (iw / ISUM.length) - 4, iy + ih + 14, '↑ 検査和の欄', 'nw-small', { parent: g, size: 11, opacity: pIcmp > 0 ? 1 : 0 });
    const fin = ISUM[ISUM.length - 1].t, by = iy + ih + (T ? 26 : 30);
    if (T) cap(k, g, pad, by, ipSay, 'nw-call', { size: 11, opacity: P(u, 0.38, 0.46) });
    cap(k, g, pad, by + (T ? 17 : 0), `ICMP：和 ${HX(fin)} → 反転 → ${HX((~fin) & 0xFFFF)}。あふれは ${V.icmpCarries} 回`, 'nw-call', { size: T ? 11 : 13, opacity: P(u, 0.88, 1) });
    if (!T) cap(k, g, pad, by + 22, '壊れていなければ、欄も含めた和は 0xFFFF になり、反転すると 0', 'nw-small', { size: 12, opacity: P(u, 0.9, 1) });
  },

  // §7: the reply written into g_tx, then request against reply byte by byte
  reply(k, g, s, u) {
    if (s >= 2) return FIGS.cost(k, g, s - 2, u);
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    const cols = 14, cw = Math.min(T ? 25 : 40, W / cols), ch = T ? Math.min(17, (k.h - 96) / 14) : Math.min(26, cw * 0.66), gx = pad + (W - cols * cw) / 2;
    if (s === 0) {
      // the order answer_echo writes g_tx in
      k.text(pad, pad + 12, T ? 'g_tx に返事を書く' : `answer_echo が g_tx に返事を書く順（${FBACK.len} バイト）`, 'nw-h', { parent: g, size: T ? 12 : 13.5, max: W });
      const order = [[0, ETH_LEN, 0.02, 0.18, 'ethernet.write_header：宛先 A、送り手 B'], [ETH_LEN, IP_LEN, 0.2, 0.42, 'ipv4.write_header：番地を入れ替え、検査和'],
        [O.data, V.pingData, 0.45, 0.7, `bytes.copy：データ ${V.pingData} バイトを枠から写す`], [ETH_LEN + IP_LEN, ICMP_LEN, 0.72, 0.92, `icmp.write_echo：Type ${V.typeRep}、検査和`]];
      const shown = (i) => { for (const [a, n, t0, t1] of order) if (i >= a && i < a + n) return P(u, t0, t1); return 0; };
      const gy = pad + (T ? 22 : 32);
      grid(k, g, gx, gy, FBACK.b, cols, cw, ch, { shown, cls: (i) => LAYER_CLS[layerOf(FBACK, i)] });
      const ly = gy + Math.ceil(FBACK.len / cols) * ch + (T ? 16 : 30), lh = T ? 16 : 24;
      order.forEach(([, , t0, , label], j) => {
        const on = P(u, t0, t0 + 0.1);
        k.text(pad, ly + j * lh, `${j + 1}`, 'nw-b', { parent: g, size: 12, opacity: 0.25 + 0.75 * on });
        k.text(pad + 16, ly + j * lh, T ? label.split('：')[0] : label, 'nw-mono', { parent: g, size: T ? 11 : 12, opacity: 0.25 + 0.75 * on, max: W - 16 });
      });
      cap(k, g, pad, ly + 4 * lh + (T ? 4 : 10), T ? `まとめて写すのはデータだけ（${nf(V.copyN)} 命令）` : `まとめて写すのはデータだけ：bytes.copy ${nf(V.copyN)} 命令（見出しの欄は値として書く）`, 'nw-call', { size: T ? 11.5 : 12.5, opacity: P(u, 0.6, 0.8) });
      return;
    }
    const y1 = pad + (T ? 22 : 32), h1 = Math.ceil(FECHO.len / cols) * ch, y2 = y1 + h1 + (T ? 24 : 40);
    k.text(pad, pad + 12, '要求（A → B）', 'nw-h', { parent: g, size: T ? 12 : 13 });
    grid(k, g, gx, y1, FECHO.b, cols, cw, ch, { cls: (i) => `${LAYER_CLS[layerOf(FECHO, i)]}${changed[i] ? ' chg' : ''}` });
    k.text(pad, y2 - (T ? 7 : 10), '返事（B → A）', 'nw-h', { parent: g, size: T ? 12 : 13 });
    const p = P(u, 0.05, 0.6);
    grid(k, g, gx, y2, FBACK.b, cols, cw, ch, { cls: (i) => `${LAYER_CLS[layerOf(FBACK, i)]}${changed[i] && p > 0.5 ? ' chg' : ''}` });
    const ny = y2 + h1 + (T ? 16 : 28);
    cap(k, g, pad, ny, `違うのは ${changedN} バイト（紫の枠）`, 'nw-chg', { size: T ? 12 : 13.5, opacity: p });
    if (ny + (T ? 17 : 24) < k.h - 4) cap(k, g, pad, ny + (T ? 17 : 24), T ? `IPv4 の検査和は同じ ${X.ipSum}` : `IPv4 の検査和はどちらも ${X.ipSum}：入れ替えても足す語は同じ`, 'nw-small', { size: T ? 11 : 12.5, opacity: P(u, 0.5, 0.9) });
    if (!T && ny + 48 < k.h - 4) cap(k, g, pad, ny + 48, `ICMP の検査和は ${HX(u16(FECHO.b, O.isum))} → ${HX(u16(FBACK.b, O.isum))}：Type が ${V.typeReq} から ${V.typeRep} になった分`, 'nw-small', { size: 12.5, opacity: P(u, 0.6, 1) });
  },
  // §7 steps 3 and 4: B's instructions by stage, then by function, each function's bar split where its one-bit shift
  // loops are
  cost(k, g, s, u) {
    const pad = 16, T = tight(k), W = k.w - 2 * pad, total = COST.total;
    const STAGE = { eth: ['Ethernet を読む', 'nw-f-eth'], ip: ['IPv4 を読む', 'nw-f-ip'], icmp: ['ICMP を読む', 'nw-f-icmp'], reply: ['返事を書く', 'nw-f-arp'], send: ['カードへ', 'nw-f-net'], rest: ['その他', 'nw-f-other'] };
    k.text(pad, pad + 12, T ? `B の echo：${nf(total)} 命令` : `B が echo に答えた ${nf(total)} 命令（receive の始めから終わり）`, 'nw-h', { parent: g, size: T ? 12.5 : 13.5, max: W });
    if (s === 0) {
      const by = pad + (T ? 28 : 48), bh = T ? 28 : 46, grow = P(u, 0.02, 0.6);
      let x = pad;
      COST.stages.forEach(([key, n]) => { const w = (n / total) * W; k.rect(x, by, Math.max(1, w * grow), bh, `nw-bar ${STAGE[key][1]}`, 2, g); x += w; });
      const r0 = ECHO_B.receive[0];
      sums.forEach(([a, b, n], j) => {
        const xa = pad + ((a - r0) / total) * W, xb = pad + ((b - r0) / total) * W, on = P(u, 0.55 + j * 0.08, 0.65 + j * 0.08);
        k.rect(xa, by + bh + 4, xb - xa, 9, 'nw-f-sum', 2, g, { opacity: on });
        if (!T && on > 0) k.text((xa + xb) / 2, by + bh + 28, nf(n), 'nw-small', { parent: g, anchor: 'middle', size: 11, opacity: on });
      });
      k.text(pad, by + bh + (T ? 30 : 52), `紫：検査和 ${sums.length} 回、合わせて ${COST.words} 語`, 'nw-sum', { parent: g, size: T ? 11.5 : 12.5, opacity: P(u, 0.6, 0.9) });
      const ly = by + bh + (T ? 52 : 90), lh = T ? Math.min(19, (k.h - ly) / 6.4) : 30;
      COST.stages.forEach(([key, n], j) => {
        const yy = ly + j * lh;
        k.rect(pad, yy - 11, 13, 13, STAGE[key][1], 2, g);
        k.text(pad + 20, yy, STAGE[key][0], 'nw-small', { parent: g, size: T ? 11.5 : 13 });
        k.text(pad + W, yy, `${nf(n)}（${pct(n, total)}）`, 'nw-hex', { parent: g, anchor: 'end', size: T ? 11.5 : 13 });
      });
      return;
    }
    // by function, each one's own instructions; the part in one-bit shift loops is the darker end of its bar
    // the biggest functions, and those whose loops took the most (be16, fold, be32 ...)
    const loops = COST.loops_by_fn || {}, byLoop = Object.keys(loops).sort((a, b) => loops[b] - loops[a]).slice(0, T ? 2 : 4);
    const shown = COST.leaves.filter(([fn], j) => j < (T ? 3 : 5) || byLoop.includes(fn)), top = pad + (T ? 24 : 40), big = shown[0][1];
    const lw = T ? W * 0.36 : W * 0.34, lh = T ? 20 : 28, room = W - lw - (T ? 50 : 70), grow = P(u, 0.02, 0.5), split = P(u, 0.45, 0.7);
    shown.forEach(([fn, n, calls], j) => {
      const yy = top + j * lh, bw = (room * n) / big * grow, loop = Math.round((COST.loops_by_fn || {})[fn] || 0);
      k.text(pad, yy + lh / 2 + 3, T ? fn.replace(/^(Bytes|checksum)\./, '') : `${fn} ×${calls}`, 'nw-mono', { parent: g, size: T ? 11 : 12.5, max: lw - 6 });
      k.rect(pad + lw, yy + 4, Math.max(2, bw), lh - 9, fn.startsWith('checksum') ? 'nw-f-sum' : fn === 'Bytes.holds' ? 'nw-f-ip' : 'nw-f-net', 2, g);
      if (loop && split > 0) k.rect(pad + lw + bw - (bw * loop) / n, yy + 4, (bw * loop) / n, lh - 9, 'nw-f-loop', 2, g, { opacity: split });
      k.text(pad + lw + bw + 6, yy + lh / 2 + 3, nf(n), 'nw-hex', { parent: g, size: 11.5 });
    });
    let y = top + shown.length * lh + (T ? 10 : 18);
    const lx = legend(k, g, pad, y, [['nw-f-loop', T ? 'ループ' : '1 ビットずつずらすループ']], T ? 11 : 12);
    k.text(lx, y, `${nf(COST.shift_loops)} 命令（${V.loopPct}）`, 'nw-hex', { parent: g, size: T ? 11 : 12.5, opacity: split });
    if (!T) cap(k, g, pad, y + 22, `範囲の確かめ holds：${nf(V.holdsN)} 命令（${V.holdsPct}）`, 'nw-small', { size: 12.5 });
    // the compiler's << n, as the build's endian.unsafe.masm has it; a short panel starts at the loop
    const code = EV.masm_shift || [];
    y += T ? 10 : 46;
    const ch = T ? 13 : 17, fit = Math.floor((k.h - y - 4) / ch);
    const from = code.length > fit - 1 ? Math.max(0, code.findIndex((l) => /^b_lsh_loop/.test(l.trim())) - 1) : 0;
    if (fit >= 6) {
      if (!T) k.text(pad, y, `be16 の (i32)p[0] << ${V.shiftBy} は、こうなった（endian.unsafe.masm）`, 'nw-lbl', { parent: g, size: 11.5 });
      code.slice(from, from + fit - 1).forEach((line, j) => {
        const inLoop = /shl|cmp r5|jz b_lsh|addis r5|jmp b_lsh/.test(line);
        k.text(pad + 8, y + (j + 1) * ch, line.replace(/\t/g, '  '), `nw-code${inLoop ? ' hot' : line.trim().startsWith(';') ? ' dim' : ''}`, { parent: g, size: 11, max: W - 8 });
      });
    }
  },

  // §8: who had each CPU from NET_PING to the line printed
  rtt(k, g, s, u) {
    if (s === 2) return FIGS.clock(k, g, u);
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    const lo = Math.floor(ASK.net_ping_ms - 2), hi = Math.ceil(ASK.wake_ms + 4);
    const lx = pad + (T ? 18 : 30), x1 = pad + W - 4, Xs = (t) => lx + ((t - lo) / (hi - lo)) * (x1 - lx);
    k.text(pad, pad + 12, T ? 'CPU を持っていたのは誰か（ms）' : '2 台の CPU を持っていたのは誰か（ホストの時計、ms）', 'nw-h', { parent: g, size: T ? 12 : 13.5, max: W });
    const lh = T ? 30 : 50, ya = pad + (T ? 38 : 84), yb = ya + lh + (T ? 50 : 96);
    for (const [name, M, y] of [['A', MA, ya], ['B', MB, yb]]) {
      k.text(pad, y + lh / 2 + 5, name, 'nw-h', { parent: g, size: 14 });
      k.rect(lx, y, x1 - lx, lh, 'nw-lane', 3, g);
      for (const [a, b, who] of M.bands) {
        const xa = Xs(Math.max(lo, a)), xb = Xs(Math.min(hi, b));
        if (xb - xa < 0.4) continue;
        k.rect(xa, y + 2, xb - xa, lh - 4, `nw-band ${bandCls(who)}`, 2, g);
        const label = T ? THREAD_SHORT[who] || who : THREAD[who] || who;
        if (xb - xa > k.width(label, 11) + 10) k.text(xa + 5, y + lh / 2 + 4, label, 'nw-onfill', { parent: g, size: 11, max: xb - xa - 8 });
      }
    }
    // A's timer ticks above its lane
    for (const [, , ms] of MA.ticks) if (ms >= lo && ms <= hi) k.line(Xs(ms), ya - 7, Xs(ms), ya - 1, 'nw-tick', g);
    if (!T) k.text(lx, ya - 10, '紫の線：A の刻み', 'nw-small', { parent: g, size: 11 });
    F.forEach((f) => {
      const fromY = f.from === 'A' ? ya + lh : yb, toY = f.from === 'A' ? yb : ya + lh;
      k.arrow(Xs(f.sent_ms), fromY, Xs(f.got_ms), toY, `nw-arrow ${f.from === 'A' ? 'a' : 'b'}`, g);
    });
    const ay = yb + lh + 8;
    k.line(lx, ay, x1, ay, 'axis', g);
    const stepMs = hi - lo > 40 ? 10 : 5;
    for (let t = Math.ceil(lo / stepMs) * stepMs; t <= hi; t += stepMs) { k.line(Xs(t), ay, Xs(t), ay + 4, 'axis', g); k.text(Xs(t), ay + 16, `${t}`, 'nw-axis-t', { parent: g, anchor: 'middle', size: 11 }); }
    // the reply's wait on A, from its interrupt to the network thread's turn
    const wy = ya - (T ? 14 : 26), xa = Xs(ECHO_A.irq_ms), xb = Xs(ECHO_A.switch_ms), p = s === 0 ? P(u, 0.3, 0.8) : 1;
    k.path(`M${xa},${wy + 5} V${wy} H${k.lerp(xa, xb, p)}`, 'nw-mark ind', g);
    if (p >= 1) k.path(`M${xb},${wy + 5} V${wy}`, 'nw-mark ind', g);
    k.text(clamp((xa + xb) / 2, lx + 80, x1 - 80), wy - 6, T ? `待ち ${nf(V.aWait2)} 命令` : `echo の返事はリングで ${nf(V.aWait2)} 命令待った`, 'nw-wait', { parent: g, anchor: 'middle', size: T ? 11 : 12.5, opacity: p });
    const ly = ay + (T ? 34 : 48);
    legend(k, g, pad, ly, [['nw-f-app', 'ping'], ['nw-f-os', 'コンポジタ'], ['nw-f-net', 'ネットワーク'], ['nw-f-idle', '空き'], ['nw-f-other', 'ほか']], 11);
    if (s === 0 && !T) {
      // each frame where it arrived: who had the CPU, how long until the network thread, how long the frame took
      const rows = [[FARP, MB.frames[0]], [FREP, MA.frames[0]], [FECHO, MB.frames[1]], [FBACK, MA.frames[1]]];
      const NAMES = { arp_request: 'ARP 要求', arp_reply: 'ARP 返事', echo_request: 'echo 要求', echo_reply: 'echo 返事' };
      const cx = [pad, pad + 120, pad + 230, pad + 410, pad + W], ty = ly + 34, rh2 = 30;
      ['フレーム', '着いた側', '割り込み時の CPU', 'スレッドまで（命令）', '処理（命令）'].forEach((h, j) => k.text(j === 4 ? cx[4] : cx[j], ty, h, 'nw-lbl', { parent: g, size: 11.5, anchor: j === 4 ? 'end' : 'start' }));
      rows.forEach(([f, fr], j) => {
        const yy = ty + 10 + j * rh2, on = P(u, 0.1 + j * 0.15, 0.25 + j * 0.15);
        k.rect(pad - 4, yy, W + 8, rh2 - 4, 'nw-row', 3, g, { opacity: on });
        const cells = [NAMES[f.name], `${f.to}（${fix(f.got_ms, 1)} ms）`, THREAD[fr.owner] || fr.owner, `${nf(fr.switch - fr.irq)}${fr.reason === 'tick' ? '（刻み）' : ''}`, nf(fr.receive[1] - fr.receive[0])];
        cells.forEach((c, i) => k.text(i === 4 ? cx[4] - 8 : cx[i] + 4, yy + rh2 / 2 + 2, c, i >= 3 ? 'nw-hex' : 'nw-small', { parent: g, size: 12, anchor: i === 4 ? 'end' : 'start', opacity: on, max: i === 4 ? 100 : cx[i + 1] - cx[i] - 8 }));
      });
    }
    if (s === 1) {
      const ry = ly + (T ? 14 : 26), rw = Math.min(W, 560), rh = T ? 26 : 34;
      k.rect(pad, ry, rw, rh, 'nw-row on', 4, g);
      k.text(pad + 8, ry + rh / 2 + 4, T ? `pid ${PID}・${V.seq}：Replied` : `g_pings：pid ${PID}、番号 ${V.seq}、${IP_B} → Replied、rtt ${CLK.rtt_units}`, 'nw-mono', { parent: g, size: T ? 11 : 12.5, max: rw - 16 });
      if (ry + rh + 22 < k.h) cap(k, g, pad, ry + rh + (T ? 16 : 24), T ? 'tell：ping に NET の印' : `識別子 ${V.ident}（pid ${PID} の下 ${V.idBits} ビット）と番号 ${V.seq} が合った → tell で ping に知らせる`, 'nw-call', { size: T ? 11.5 : 12.5, opacity: P(u, 0.3, 0.8) });
    }
    if (s === 3) {
      const ry = ly + (T ? 16 : 30), lh2 = T ? 14 : 19;
      const lines = [...EV.printed, ...(T ? [] : ['', `ip -s（A と B で同じ）：${EV.ip_s.A[1]}`, `　${EV.ip_s.A[2]}`])];
      lines.forEach((line, j) => { if (ry + j * lh2 < k.h - 2) k.text(pad, ry + j * lh2, line, `nw-mono${j === 1 ? ' nw-b' : ''}`, { parent: g, size: 11, max: W, opacity: P(u, j * 0.1, j * 0.1 + 0.2) }); });
    }
  },
  // §8 step 3: A's clock as the timer gave it: each tick a band, the clock climbing its units and then standing; the two
  // readings clock_now took, and the instructions between ticks
  clock(k, g, u) {
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    const units = FX['emu.CLOCK_UNITS'], shift = Math.log2(units);
    const ticks = [...CLK.ticks_before, ...CLK.ticks_between];   // [instruction, clock at it, ms]
    const lo = Math.floor(ticks[0][2] - 2), hi = Math.ceil(CLK.reply.ms + 3);
    const t0 = ticks[0][1] >> shift, bands = (CLK.reply.clock >> shift) - t0 + 1;
    const x0 = pad + (T ? 50 : 76), x1 = pad + W - 6, y0 = pad + (T ? 34 : 56), y1 = k.h - pad - (T ? 70 : 112);
    const Xs = (t) => x0 + ((t - lo) / (hi - lo)) * (x1 - x0), Ys = (v) => y1 - (v / bands) * (y1 - y0);
    k.text(pad, pad + 12, T ? 'A のタイマー' : `A のタイマー（1 刻み ${units} 目盛り）と、ホストの時計`, 'nw-h', { parent: g, size: T ? 12 : 13.5, max: W });
    for (let v = 0; v < bands; v++) {
      k.rect(x0, Ys(v + 1), x1 - x0, Ys(v) - Ys(v + 1), v % 2 ? 'nw-lane' : 'nw-card', 0, g);
      k.text(x0 - 6, (Ys(v) + Ys(v + 1)) / 2 + 4, T ? HX(t0 + v, 4) : `刻み ${HX(t0 + v, 4)}`, 'nw-axis-t', { parent: g, anchor: 'end', size: 11 });
    }
    k.line(x0, y1, x1, y1, 'axis', g);
    const stepMs = hi - lo > 40 ? 10 : 5;
    for (let t = Math.ceil(lo / stepMs) * stepMs; t <= hi; t += stepMs) { k.line(Xs(t), y1, Xs(t), y1 + 4, 'axis', g); k.text(Xs(t), y1 + 16, `${t}`, 'nw-axis-t', { parent: g, anchor: 'middle', size: 11 }); }
    k.text(x1, y1 + 30, 'ms（ホスト）', 'nw-axis-t', { parent: g, anchor: 'end', size: 11 });
    // the staircase: a tick taken on time finds the clock near unit 0 of it, a late one finds it further on (at the last
    // unit if it is a period late); from there it climbs to the last unit, then stands
    const period = 1000 / FX['ping.TICKS_PER_SECOND'];
    let d = '';
    ticks.forEach(([, clock, ms], j) => {
      const v = (clock >> shift) - t0, until = j + 1 < ticks.length ? ticks[j + 1][2] : hi, from = (clock & (units - 1)) / units, full = Math.min(until, ms + period * (1 - from));
      d += `${j ? 'L' : 'M'}${Xs(ms).toFixed(1)},${Ys(v + Math.min(from, (units - 1) / units)).toFixed(1)} L${Xs(full).toFixed(1)},${Ys(v + (units - 1) / units).toFixed(1)} L${Xs(until).toFixed(1)},${Ys(v + (units - 1) / units).toFixed(1)} `;
    });
    ticks.forEach(([, , ms]) => k.line(Xs(ms), y0 - 4, Xs(ms), y1, 'nw-tick dim', g));
    k.path(d, 'nw-line new', g);
    // the instructions from one tick to the next: the busy ones waited for the floor (red)
    const gaps = P(u, 0.45, 0.9);
    ticks.forEach(([n, , ms], j) => {
      if (j === 0) return;
      const gap = n - ticks[j - 1][0], on = clamp(gaps * ticks.length - j + 1, 0, 1);
      if (on > 0 && (!T || gap >= V.minInstrs)) tag(k, g, (Xs(ms) + Xs(ticks[j - 1][2])) / 2, y0 - 8, nf(gap), gap >= V.minInstrs ? 'nw-no' : 'nw-small', { anchor: 'middle', size: 11, opacity: on });
    });
    // the two readings: the timer's value, and sent_clock as clock_now returned it (less g_clock_base)
    const read = P(u, 0.02, 0.3);
    [CLK.sent, CLK.reply].forEach((r, j) => {
      const v = (r.clock >> shift) - t0 + (r.clock & (units - 1)) / units, x = Xs(r.ms), y = Ys(v), on = clamp(read * 2 - j, 0, 1);
      if (on <= 0) return;
      k.circle(x, y, 5.5, 'nw-dot read', g, { opacity: on });
      const label = T ? HX(r.clock, 8) : `${j ? '返事を読んだ時' : 'NET_PING の時'} ${HX(r.clock, 8)}`, lw = k.width(label, T ? 11 : 12, true) + 12;
      const left = x - 10 - lw >= x0, ax = left ? x - 10 : x + 10, anchor = left ? 'end' : 'start', ty = y + (j ? 24 : -14);
      tag(k, g, ax, ty, label, 'nw-mono nw-b', { anchor, size: T ? 11 : 12, opacity: on });
      if (!T) tag(k, g, ax, ty + (j ? 18 : -18), `clock_now ${HX(r.kernel, 8)}`, 'nw-mono nw-small', { anchor, size: 11, opacity: on });
    });
    const ny = y1 + (T ? 34 : 50), lh = T ? 16 : 22;
    cap(k, g, pad, ny, `差 ${nf(CLK.rtt_units)} 目盛り = ${V.rttTicks} 刻み → time=${X.timeText} ms`, 'nw-call', { size: T ? 12 : 13.5, opacity: P(u, 0.25, 0.4) });
    cap(k, g, pad, ny + lh, T ? `タイマーの下 ${V.clockShift} ビットは 2 回とも ${V.unitMax}` : `2 回ともタイマーの下 ${V.clockShift} ビットは ${V.unitMax}（${HX(CLK.sent.clock & (units - 1), 2)}）：刻みの最後の目盛りで止まっていた`, 'nw-small', { size: T ? 11 : 12.5, opacity: P(u, 0.35, 0.5) });
    cap(k, g, pad, ny + 2 * lh, T ? `忙しいと刻みは ${nf(V.minInstrs)} 命令ごと` : `働いている CPU には、次の刻みは前の刻みから ${nf(V.minInstrs)} 命令あと（赤い数）`, 'nw-no', { size: T ? 11 : 12.5, opacity: P(u, 0.8, 0.95) });
  },

  // §9: what one frame holds the interrupts for; and how often ARP asks again
  why(k, g, s, u) {
    const pad = 16, T = tight(k), W = k.w - 2 * pad;
    k.text(pad, pad + 12, T ? '割り込みを止めたままの命令' : 'スレッドが割り込みを止めたまま 1 フレームを処理した命令', 'nw-h', { parent: g, size: T ? 12 : 13.5, max: W });
    const bars = [['ARP の要求（B）', V.holdArpB], [`echo ${V.hold98} バイト`, V.holdN98], [`echo ${V.hold1514} バイト`, V.holdN1514]].filter((b) => b[1]);
    const big = Math.max(...bars.map((b) => b[1]), V.minInstrs) * 1.06;
    const top = pad + (T ? 32 : 56), lh = T ? 44 : 64, Xs = (n) => pad + (n / big) * W;
    bars.forEach(([label, n], j) => {
      const y = top + j * lh, grow = P(u, 0.05 + j * 0.12, 0.4 + j * 0.12), x = Xs(n) * grow + (1 - grow) * pad;
      k.text(pad, y, label, 'nw-small', { parent: g, size: T ? 11.5 : 12.5 });
      k.rect(pad, y + 6, Math.max(2, x - pad), T ? 16 : 24, 'nw-bar nw-f-net', 3, g);
      const right = x + 70 > pad + W;
      k.text(right ? x - 6 : x + 6, y + (T ? 19 : 23), nf(n), right ? 'on-strong' : 'nw-hex', { parent: g, size: T ? 11.5 : 12.5, anchor: right ? 'end' : 'start' });
    });
    const fy2 = top + bars.length * lh - 10;
    k.line(Xs(V.minInstrs), top - 14, Xs(V.minInstrs), fy2, 'nw-floor', g);
    k.text(Xs(V.minInstrs) + 4, fy2 + 14, T ? `刻みの最短 ${nf(V.minInstrs)}` : `働いている CPU の、刻みと刻みの最短：${nf(V.minInstrs)} 命令`, 'nw-no', { parent: g, size: 11.5, max: pad + W - Xs(V.minInstrs) - 6 });
    let y = fy2 + (T ? 34 : 50);
    cap(k, g, pad, y, T ? `${V.hold1514} B の echo：${V.holdMs1514} ms 割り込みなし` : `${V.hold1514} バイトの echo で ${V.holdMs1514} ms、タイマーもマウスもキーも待たされる`, 'nw-call', { size: T ? 11.5 : 13 });
    // ARP's retries in the exercise run (try_ping.py): three requests on the host's clock, against 1 a second
    const fr = (TRY.frames || []).map((f) => f[0]);
    if (fr.length && !T) {
      y += 52;
      k.text(pad, y, `ARP の問い直し：いない相手に ping した時（やってみる 3）、A が出した要求`, 'nw-h', { parent: g, size: 13, max: W });
      const tx0 = pad + 10, tx1 = pad + W - 10, sec = 1000, Xt = (ms) => tx0 + (ms / sec) * (tx1 - tx0), ly = y + 40;
      k.line(tx0, ly, tx1, ly, 'axis', g);
      for (let t = 0; t <= sec; t += 250) { k.line(Xt(t), ly, Xt(t), ly + 4, 'axis', g); k.text(Xt(t), ly + 16, `${t}`, 'nw-axis-t', { parent: g, anchor: 'middle', size: 11 }); }
      k.text(tx1, ly + 30, 'ms', 'nw-axis-t', { parent: g, anchor: 'end', size: 11 });
      fr.forEach((t, j) => {
        const ms = (t - fr[0]) * 1000, on = P(u, 0.4 + j * 0.15, 0.5 + j * 0.15);
        k.circle(Xt(ms), ly - 10, 6, 'nw-dot ind', g, { opacity: on });
        k.text(Xt(ms), ly - 22, `${Math.round(ms)}`, 'nw-mono', { parent: g, anchor: 'middle', size: 11, opacity: on });
      });
      cap(k, g, pad, ly + 52, `1 秒に ${V.arpPerS} 回の割合。RFC 1122 の勧めは、宛先ごとに 1 秒 1 回まで`, 'nw-small', { size: 12.5 });
    }
  },
};

// the exercises' outputs, as the commands printed them when record.py ran them
const fill = (id, text) => { const e = document.getElementById(id); if (e) e.textContent = text; else console.warn(`章: ${id} が無い`); };
fill('cmd-run', ['make run-net', EV.line, 'ip -s'].join('\n'));
fill('out-ping', [`$ ${EV.line}`, ...EV.printed, EV.exit, '$ ip -s', ...EV.ip_s.A].join('\n'));
fill('out-tcpdump', (C.tcpdump || ['(tcpdump が無かった)']).join('\n'));
fill('cmd-try', 'python3 docs/atlas/pages/learn-network/try_ping.py');
fill('out-try', TRY.output ? [`A $ ${TRY.line}`, ...TRY.output.replace(/\n$/, '').split('\n'), `[exit ${TRY.code}]`, `$ tcpdump -r build/tmp/learn-network/try/A.pcap -n -e`, ...(TRY.tcpdump || [])].join('\n') : '');
// flood.py's own lines; the lines it prints every half second are cut in the middle of each phase
const floodOut = (run, line) => {
  const sample = (l) => (l.match(/^\s+[\d.]+ s\s+(calm|flood|after)\s/) || [])[1];
  const lines = (run.printed || []).slice();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const out = [`$ ${line}`];
  for (let i = 0; i < lines.length;) {
    const ph = sample(lines[i]);
    if (!ph) { out.push(lines[i]); i++; continue; }
    let j = i;
    while (j < lines.length && sample(lines[j]) === ph) j++;
    const run2 = lines.slice(i, j);
    out.push(...(run2.length > 5 ? [...run2.slice(0, 3), '      …', run2[run2.length - 1]] : run2));
    i = j;
  }
  return out.join('\n');
};
fill('out-flood', FB.printed && FO.printed ? `${floodOut(FB, 'python3 docs/atlas/pages/learn-network/flood.py')}\n\n${floodOut(FO, 'python3 docs/atlas/pages/learn-network/flood.py --old')}` : '');
if (!FB.printed || !FO.printed) console.warn('章: flood.py の出力が記録に無い');
fill('out-e2e', C.e2e ? C.e2e.lines.join('\n') : '');

// ---- the chapter: the course follows the step being read with these figures ----
for (const sec of document.querySelectorAll('.sec[data-title]')) {
  sec.dataset.title = sec.dataset.title.replace(/\{(\w+)\}/g, (all, name) => (X[name] != null ? X[name] : (console.warn(`章: 見出しの ${name} が無い`), all)));
}
course({
  V, X, FIGS, map: 'MyOS', minText: 11,
  sources: [
    `数：${(EV.date || '').slice(0, 10)} に、2 台をつないで A で ${EV.line} を打った 1 回。2 台とも build/disk.img の写しで起動し、カードのキャプチャ、エミュレータのタイムライン（時刻と命令の数）、すべての呼び出しと割り込みの記録（MyProfiler の trace）、B のプロファイル（命令の番地ごとの数）を取った。命令の数はそこから数え、時刻はキャプチャ（ホストの時計）にそろえた。1 ビットずつのループは、カーネルの機械語から CMP・JZ・SHL/SHR・ADDIS・JMP の並びを探して数えた。リングの中身と、時計のもとの g_clock_base（${X.clockBase}）は、終わったあとで memory.read で読んだ。`,
    `同じ ping を記録なしでもう一度走らせた（${(PL.date || '').slice(0, 10)}）：フレームごとの命令の数（net rx）は A ${PL.A.rx_spans.map(nf).join('・')}、B ${PL.B.rx_spans.map(nf).join('・')} で、記録した回と${plainSame ? '同じ' : '違う'}。出た行は「${PL.printed[1]}」で、time= は記録した回（${EVENT_TIME} ms）と${PLAIN_TIME === EVENT_TIME ? '同じ' : '違う'}。キャプチャで見た往復は ${fix(PL.rtt_wall_ms, 1)} ms だった。`,
    `洪水：flood.py が 1 台に洪水を流し（今のカーネルと、drain_hw を修正前に戻して build/tmp で組み立てたカーネル）、カーネルの刻みの数（g_irq_count）と空きの時間（g_idle_time）を memory.read で、進んだ命令の数を machine.run の答えで、${FB.every_s} 秒ごとに読んだ。1 フレームの長さは、record.py が ${HO.echoes.map((e) => e.frame).join(' バイトと ')} バイトの echo の要求を 1 台に送って、タイムラインの net rx で測った（ARP の要求は、上の 1 回の B のタイムラインから）。やってみる 3 は try_ping.py の出力で、ping のあいだ A の画面は読まず、A のタイムラインで、要求と要求のあいだに CPU が続けて働いた長さと、そのあいだに来たタイマーの割り込みを見た。`,
    'xv6：MIT 6.1810 の net 演習（https://pdos.csail.mit.edu/6.1810/2026/labs/net.html と 2025 年の https://pdos.csail.mit.edu/6.1810/2025/labs/net.html、コードは git://g.csail.mit.edu/xv6-labs-2026 と xv6-labs-2025 の net ブランチ：kernel/e1000.c、kernel/net.c、kernel/trap.c、user/nettest.c）。',
    'Linux v7.3：Documentation/networking/napi.rst、net/core/hotdata.c、Documentation/admin-guide/sysctl/net.rst、kernel/softirq.c、drivers/net/ethernet/intel/e1000/e1000.h、include/linux/skbuff.h、Documentation/networking/skbuff.rst、Documentation/networking/checksum-offloads.rst、include/uapi/linux/if_link.h（rx_missed_errors）、include/uapi/linux/neighbour.h、net/core/neighbour.c、net/ipv4/arp.c、net/ipv4/icmp.c、net/ipv4/af_inet.c、Documentation/networking/ip-sysctl.rst（https://github.com/torvalds/linux/tree/v7.3）。man 7 arp と man 7 icmp（https://man7.org/linux/man-pages/man7/arp.7.html、https://man7.org/linux/man-pages/man7/icmp.7.html）。',
    '受信のライブロック：J. Mogul, K. K. Ramakrishnan, "Eliminating Receive Livelock in an Interrupt-driven Kernel", USENIX 1996（https://pdos.csail.mit.edu/6.1810/2026/readings/mogul96usenix.pdf）、ACM TOCS 15(3), 1997。NAPI がこれに由来することは J. H. Salim ほか "Beyond Softnet"（USENIX ALS 2001）。',
    'RFC：826（ARP）、791（IPv4）、792（ICMP）、768（UDP）、1071（検査和）、1122（ホストの要件：2.3.2.1 ARP の古い答えを捨てる・問いは 1 秒 1 回まで、3.2.1.3 送り手の番地、3.3.2 組み立て直し）、1624（検査和の差分の計算）。https://www.rfc-editor.org/rfc/rfc826 など。',
    `作り方：python3 docs/atlas/pages/learn-network/record.py が 2 台を走らせて記録を取り、コードと数をこの章の data/chapter.json に書く（${C.record_seconds ? `この記録では ${Math.round(C.record_seconds / 60)} 分ほど。` : ''}--raw は最後の記録を読み直すだけ）。make atlas がページにする。`,
  ],
});
