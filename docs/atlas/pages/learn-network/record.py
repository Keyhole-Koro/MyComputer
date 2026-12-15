"""Records what chapter 13 「ネットワーク」 shows: the code it reads, the ping it follows, and the measurements it
quotes.

The code is cut from the commits the root pins (git show, not the working tree) with _course/excerpts.py, by what the
lines say, so the excerpts follow the code when it moves; a marker that no longer matches stops this. The numbers the
text gives from the code (register addresses, the ring's 16 slots, the 250-tick ARP retry ...) are read from the same
commits here, so the text follows the code too.

The event: two machines wired together (lab.py), both just booted, A (02:00:00:00:00:01, 10.0.0.1) and B (:02,
10.0.0.2). `ping -c 1 10.0.0.2` is typed into A's Terminal. Both cards write their captures; both emulators keep a
timeline (when each thing happened, with the instruction count beside it) and run with the profiler on, which logs
every call and interrupt with the instructions retired and the timer's clock (trace.start all). From these:

- the four frames: their bytes, and when each left one machine and reached the other (host wall clock);
- on each machine, for each frame: the network interrupt, who had the CPU, when the network thread got it and why
  (a timer tick, or an idle CPU), the frame handled, the reply sent: instruction counts from the trace;
- the path of NET_PING through A's kernel, and the two readings of the clock the round-trip time is made of (the
  timer's, from the trace; the kernel clock net.clock_now returns subtracts the reading the scheduler started at,
  g_clock_base, which is read from each machine with memory.read once the ping is over);
- the cost of B's answer to the echo, by function (the trace) and the part of it spent in one-bit shift loops
  (the profile's per-PC counts over the window, with the loops found in the kernel image);
- what A's Terminal printed, and `ip -s` on both machines afterwards.

The same ping again with the profiler off (the plain run) gives the instruction counts frame by frame to compare and
the speed of the emulator without the recording. Then: an echo request of 98 and of 1514 bytes from this script to
one machine (how long the network thread holds interrupts for one frame); the flood of flood.py on the kernel as built
and with the old drain_hw, with what flood.py printed; the exercise of try_ping.py; tcpdump on A's capture; and the
network E2E test.

    python3 docs/atlas/pages/learn-network/record.py          # about 3 minutes: runs everything again
    python3 docs/atlas/pages/learn-network/record.py --raw    # only re-read the last runs (build/tmp/learn-network/record)
    python3 docs/atlas/pages/learn-network/record.py --no-e2e # everything but the network E2E test
"""
from __future__ import annotations

import argparse
import contextlib
import datetime
import io
import json
import re
import shutil
import socket
import struct
import subprocess
import sys
import time
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / 'data'
RAW = ROOT / 'build' / 'tmp' / 'learn-network' / 'record'
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / '_course'))
sys.dont_write_bytecode = True
from excerpts import cut, pins, show, sources  # noqa: E402
import lab  # noqa: E402
from myprofiler import trace  # noqa: E402

EMU, KER, OS_, STD = 'runtime/MyEmulator', 'system/MyKernel', 'system/MyOS', 'toolchain/MyStdLib'
LINE = 'ping -c 1 10.0.0.2'

# id: (repository, file, [pieces], language); the pieces are _course/excerpts.py's.
EXCERPTS = {
    # 1: two machines, one wire
    'run.machines': ('', 'qa/runners/run_net_pair.py', [('lines', 'MACHINES = (', '("B", "02:00:00:00:00:02", 9002, 9001),', 1)], 'py'),
    'run.cmd': ('', 'qa/runners/run_net_pair.py', [('lines', 'self.command = [', '"--title", f"MyComputer {name} {self.address}",')], 'py'),
    'os.boot': (OS_, 'src/boot/main.unsafe.mln', [('lines', '    if (!net_device.link_up()) {', 'Result<i32, SchedulerError> net_task = scheduler.spawn_kernel_thread(net.run, TASK_STACK_BYTES);')], 'mln'),
    'os.init': (OS_, 'src/net/net.unsafe.mln', [('lines', 'export bool init() {', 'i32 host = (i32)g_mac.octets[5];'),
                                                ('lines', 'g_ip = ipv4.address(10, 0, 0, host);', 'g_ip = ipv4.address(10, 0, 0, host);')], 'mln'),
    'emu.transmit': (EMU, 'src/machine/net.rs', [('fn', 'fn transmit(&mut self, ram: &Ram) -> Result<(), Refused> {')], 'rust'),
    'emu.poll': (EMU, 'src/machine/net.rs', [('fn', 'fn poll(&mut self) -> bool {')], 'rust'),
    # 2: ping asks the OS
    'app.ping': (OS_, 'user/apps/ping.mln', [('lines', 'Result<_, NetError> sent = net.ping_send(ip, sequence);', 'Result<_, NetError> sent = net.ping_send(ip, sequence);'),
                                             ('lines', 'case net.ping_result(sequence) of {', 'print_ms(reply.rtt);', 1)], 'mln'),
    'lib.ping': (STD, 'hosted/net.unsafe.mln', [('fn', 'void wait_for_news() {'), ('fn', 'export Result<_, NetError> ping_send(i32 ip, i32 sequence) {'),
                                                ('fn', 'export Result<PingReply, NetError> ping_result(i32 sequence) {')], 'mln'),
    'c.ping': ('', 'contracts/myos/net-args.contract.mln', [('lines', 'export struct NetPingArgs {', 'export impl OsCall for NetPingArgs = OsService::NET_PING;')], 'mln'),
    'os.ping': (OS_, 'src/net/net.unsafe.mln', [('fn', 'export Result<_, NetError> ping(Pid owner, i32 destination, i32 sequence) {')], 'mln'),
    'os.send_ip': (OS_, 'src/net/net.unsafe.mln', [('fn', 'Result<_, NetError> send_ip(i32 destination, i32 ip_length, i32 protocol, i32 ping) {')], 'mln'),
    'os.ping_result': (OS_, 'src/net/net.unsafe.mln', [('fn', 'export Result<PingReply, NetError> ping_result(Pid owner, i32 sequence) {')], 'mln'),
    'os.arm_for': (OS_, 'src/net/syscall.unsafe.mln', [('fn', 'void arm_for(bool pending) {')], 'mln'),
    # 3: ARP
    'arp.write': (OS_, 'src/net/arp.mln', [('fn', 'i32 write(Bytes packet, ArpOp op, MacAddr sha, i32 spa, MacAddr tha, i32 tpa) {'),
                                           ('fn', 'export i32 write_request(Bytes packet, MacAddr sha, i32 spa, i32 tpa) {'),
                                           ('fn', 'export i32 write_reply(Bytes packet, MacAddr sha, i32 spa, ArpPacket request) {')], 'mln'),
    'os.send_arp': (OS_, 'src/net/net.unsafe.mln', [('fn', 'void send_arp_request(i32 ip) {'), ('fn', 'bool transmit(Bytes frame, i32 length) {')], 'mln'),
    'eth.pad': (OS_, 'src/net/ethernet.mln', [('fn', 'export i32 pad(Bytes frame, i32 length) {')], 'mln'),
    'os.receive_arp': (OS_, 'src/net/net.unsafe.mln', [('fn', 'void receive_arp(Bytes payload) {')], 'mln'),
    'os.learn': (OS_, 'src/net/net.unsafe.mln', [('fn', 'void learn(i32 ip, MacAddr mac) {'), ('fn', 'void release_waiting(i32 ip, MacAddr mac) {')], 'mln'),
    'arp.cache': (OS_, 'src/net/arp.mln', [('lines', 'export const i32 LIFETIME_TICKS = 60000;', 'export const i32 LIFETIME_TICKS = 60000;'),
                                           ('fn', 'bool out_of_date(ArpEntry entry, i32 now) {'),
                                           ('fn', 'export Option<MacAddr> (borrow ArpCache cache) lookup(i32 ip, i32 now) {')], 'mln'),
    # 4: the card
    'k.regs': (KER, 'src/io/net.unsafe.mln', [('lines', 'i32 NET_CMD_ADDR = 0x24000130;', 'i32 STATUS_ERROR = 8;')], 'mln'),
    'k.send': (KER, 'src/io/net.unsafe.mln', [('fn', 'bool take_error() {'), ('fn', 'bool command(i32 command, i32 address, i32 length) {'),
                                              ('fn', 'export bool send(i32 addr, i32 len) {')], 'mln'),
    'emu.command': (EMU, 'src/machine/net.rs', [('fn', 'fn command(&mut self, cmd: u32, ram: &mut Ram) {')], 'rust'),
    # 5: a frame arrives
    'emu.service': (EMU, 'src/machine/run_loop.rs', [('lines', 'if self.execution.service_ticks == 0 || self.cpu.waiting_for_interrupt {', 'self.poll_devices();'),
                                                     ('lines', 'self.execution.service_ticks = (self.execution.service_ticks + 1) % 1000;', 'self.execution.service_ticks = (self.execution.service_ticks + 1) % 1000;')], 'rust'),
    'emu.service_net': (EMU, 'src/machine/net.rs', [('fn', 'pub(super) fn service_net(&mut self) {')], 'rust'),
    'k.dispatch': (KER, 'src/kernel/irq_dispatch.unsafe.mln', [('lines', 'i32 cause = mem.read_word(IRQ_CAUSE_ADDR);', 'mem.write_word(IRQ_CAUSE_ADDR, cause);'),
                                                               ('lines', 'if (cause & IRQ_CAUSE_NET) {', 'thread.notify_all(KernelSignal::NET);', 1)], 'mln'),
    'k.ring': (KER, 'src/io/net.unsafe.mln', [('lines', 'const i32 SLOTS = 16;', 'i32 g_count = 0;')], 'mln'),
    'k.resume': (KER, 'src/kernel/scheduler.unsafe.mln', [('fn', 'export i32 resume_after_interrupt(i32 sp) {')], 'mln'),
    'k.drain': (KER, 'src/io/net.unsafe.mln', [('fn', 'export void drain_hw() {')], 'mln'),
    'k.pop': (KER, 'src/io/net.unsafe.mln', [('fn', 'export void pop() {')], 'mln'),
    'os.run': (OS_, 'src/net/net.unsafe.mln', [('fn', 'export void run() {')], 'mln'),
    'os.run_timers': (OS_, 'src/net/net.unsafe.mln', [('lines', 'i32 run_timers() {', 'if (g_waits[i].used) { due = sooner(due, g_waits[i].next_tick); }')], 'mln'),
    'os.receive_some': (OS_, 'src/net/net.unsafe.mln', [('lines', 'const i32 FRAMES_PER_PASS = 4;', 'const i32 FRAMES_PER_PASS = 4;'),
                                                        ('fn', 'void receive_some() {')], 'mln'),
    # 6: the layers
    'os.receive': (OS_, 'src/net/net.unsafe.mln', [('fn', 'void receive(Bytes frame) {')], 'mln'),
    'eth.parse': (OS_, 'src/net/ethernet.mln', [('fn', 'export Result<EthernetFrame, EthernetError> parse(Bytes frame) {')], 'mln'),
    'endian.view': (OS_, 'src/net/endian.unsafe.mln', [('lines', 'export struct Bytes {', '};'), ('fn', 'export Bytes (Bytes b) slice(i32 start, i32 end) {')], 'mln'),
    'ip.parse': (OS_, 'src/net/ipv4.mln', [('fn', 'export Result<Ipv4Packet, Ipv4Error> parse(Bytes packet) {')], 'mln'),
    'os.receive_ipv4': (OS_, 'src/net/net.unsafe.mln', [('fn', 'void receive_ipv4(EthernetFrame link) {')], 'mln'),
    'icmp.parse': (OS_, 'src/net/icmp.mln', [('fn', 'export Result<IcmpEcho, IcmpError> parse_echo(Bytes message) {')], 'mln'),
    'cs.sum': (OS_, 'src/net/checksum.mln', [('fn', 'i32 fold(i32 sum) {'), ('fn', 'i32 add_word(i32 sum, i32 word) {'), ('fn', 'export i32 add(i32 sum, Bytes data) {'),
                                             ('fn', 'export i32 finish(i32 sum) {')], 'mln'),
    # 7: the reply
    'os.answer': (OS_, 'src/net/net.unsafe.mln', [('fn', 'void answer_echo(EthernetFrame link, Ipv4Packet packet, IcmpEcho echo) {')], 'mln'),
    'ip.write': (OS_, 'src/net/ipv4.mln', [('fn', 'export i32 write_header(Bytes packet, i32 source, i32 destination, i32 protocol,')], 'mln'),
    'icmp.write': (OS_, 'src/net/icmp.mln', [('fn', 'export i32 write_echo(Bytes message, EchoType type, i32 identifier, i32 sequence_number, Bytes data) {')], 'mln'),
    'endian.be16': (OS_, 'src/net/endian.unsafe.mln', [('fn', 'bool (Bytes b) holds(i32 offset, i32 count) {'), ('fn', 'export i32 (Bytes b) be16(i32 offset) {')], 'mln'),
    'emu.shl': (EMU, 'src/machine/cpu_exec.rs', [('lines', 'Opcode::Shl => {', 'self.update_zero_flag(value);', 6)], 'rust'),
    # 8: back as one line
    'os.echo_reply': (OS_, 'src/net/net.unsafe.mln', [('fn', 'void receive_echo_reply(Ipv4Packet packet, IcmpEcho echo) {')], 'mln'),
    'os.clock': (OS_, 'src/net/net.unsafe.mln', [('fn', 'i32 clock_now() {')], 'mln'),
    'k.clock': (KER, 'src/kernel/scheduler.unsafe.mln', [('fn', 'export void charge_elapsed() {'),
                                                         ('lines', 'export i32 cpu_total() { return g_clock_charged - g_clock_base; }', 'export i32 cpu_total() { return g_clock_charged - g_clock_base; }'),
                                                         ('lines', 'i32 clock = mem.read_word(TIMER_ADDR);', 'g_clock_charged = clock;')], 'mln'),
    'emu.timer': (EMU, 'src/machine/timer.rs', [('lines', 'const MIN_INSTRS_PER_TICK: u64 = 200_000;', 'const MIN_INSTRS_PER_TICK: u64 = 200_000;'),
                                                ('lines', 'if !cpu_idle', 'return false;', 1),
                                                ('fn', 'pub fn clock(&self) -> u32 {')], 'rust'),
    'app.print_ms': (OS_, 'user/apps/ping.mln', [('lines', 'const i32 CLOCK_PER_TICK = 256;', 'const i32 CLOCK_PER_TICK = 256;'), ('fn', 'void print_ms(i32 rtt) {')], 'mln'),
}

# the threads, as the text calls them
THREAD_NAMES = {'compositor': 'コンポジタ', 'net': 'ネットワークのスレッド', 'shell': 'カーネルの shell', 'automation': '自動操作',
                'idle': '空き（WFI）', 'ping': 'ping', 'sh': 'sh', 'terminal': 'Terminal', 'editor': 'Editor'}


# ---- what the code says ----

def enum_values(text, name, where):
    """`enum Name { A = 1, B, ... }` (comments dropped) as {name: value}."""
    body = re.search(r'enum\s+' + name + r'\s*\{(.*?)\}', re.sub(r'//[^\n]*', '', text), re.S)
    if not body:
        raise SystemExit(f'{where}: no enum {name}')
    out, value = {}, 0
    for entry in body.group(1).split(','):
        entry = entry.strip()
        if not entry:
            continue
        key, _, explicit = entry.partition('=')
        if explicit.strip():
            value = int(explicit.strip(), 0)
        out[key.strip().split('(')[0]] = value
        value += 1
    return out


def number(text, pattern, where):
    m = re.search(pattern, text)
    if not m:
        raise SystemExit(f'{where}: no {pattern!r} (the code moved; update record.py)')
    return int(m.group(1).replace('_', ''), 0)


def facts(repos):
    """The numbers the chapter reads from the code, at the pinned commits."""
    f = {}
    c = show(repos, EMU, 'src/constants.rs')
    io_base = number(c, r'pub const IO_BASE: u32 = (0x[0-9A-Fa-f_]+);', 'constants.rs')
    for reg in ('CMD', 'STATUS', 'ADDR', 'LEN'):
        f[f'emu.NET_{reg}_ADDR'] = io_base + number(c, rf'pub const NET_{reg}_ADDR: u32 = IO_BASE \+ (0x[0-9A-Fa-f]+);', 'constants.rs')
    for cmd in ('TX', 'RX', 'MAC'):
        f[f'emu.NET_CMD_{cmd}'] = number(c, rf'pub const NET_CMD_{cmd}: u32 = (\d+);', 'constants.rs')
    for bit in ('LINK_UP', 'RX_READY', 'RX_OVERRUN', 'ERROR'):
        f[f'emu.NET_STATUS_{bit}'] = 1 << number(c, rf'pub const NET_STATUS_{bit}: u32 = 1 << (\d+);', 'constants.rs')
    for k in ('NET_MIN_FRAME', 'NET_MAX_FRAME', 'NET_RX_FIFO_DEPTH'):
        f[f'emu.{k}'] = number(c, rf'pub const {k}: usize = (\d+);', 'constants.rs')
    f['emu.IRQ_NET_BIT'] = number(c, r'pub const IRQ_CAUSE_NET: u32 = 1 << (\d+);', 'constants.rs')
    f['emu.POLL_BUDGET'] = number(show(repos, EMU, 'src/machine/net.rs'), r'const POLL_BUDGET: usize = (\d+);', 'net.rs')
    f['emu.SERVICE_EVERY'] = number(show(repos, EMU, 'src/machine/run_loop.rs'), r'service_ticks \+ 1\) % (\d+);', 'run_loop.rs')
    t = show(repos, EMU, 'src/machine/timer.rs')
    f['emu.MIN_INSTRS_PER_TICK'] = number(t, r'const MIN_INSTRS_PER_TICK: u64 = ([\d_]+);', 'timer.rs')
    # the timer resyncs its clock to now when it is more than this many ticks behind, and those ticks are never counted
    f['emu.TIMER_LAG'] = number(t, r'now\.duration_since\(self\.last_fire\) > period \* (\d+)', 'timer.rs')
    f['flood.NOT_US'] = re.search(r"^NOT_US = bytes\.fromhex\('([0-9a-f]{12})'\)", (HERE / 'flood.py').read_text(encoding='utf-8'), re.M).group(1)
    f['emu.CLOCK_UNITS'] = 1 << number(t, r'pub const CLOCK_SHIFT: u32 = (\d+);', 'timer.rs')
    k = show(repos, KER, 'src/io/net.unsafe.mln')
    f['k.SLOTS'] = number(k, r'const i32 SLOTS = (\d+);', 'net.unsafe.mln (kernel)')
    f['k.MAX_FRAME'] = number(k, r'export const i32 MAX_FRAME = (\d+);', 'net.unsafe.mln (kernel)')
    for reg in ('CMD', 'STATUS', 'ADDR', 'LEN'):
        if number(k, rf'i32 NET_{reg}_ADDR = (0x[0-9A-Fa-f]+);', 'net.unsafe.mln (kernel)') != f[f'emu.NET_{reg}_ADDR']:
            raise SystemExit(f'the kernel and the emulator disagree on NET_{reg}_ADDR')
    f['k.IRQ_CAUSE_NET'] = number(show(repos, KER, 'src/kernel/irq_dispatch.unsafe.mln'), r'i32 IRQ_CAUSE_NET = (\d+);', 'irq_dispatch')
    if f['k.IRQ_CAUSE_NET'] != 1 << f['emu.IRQ_NET_BIT']:
        raise SystemExit('the kernel and the emulator disagree on the network interrupt bit')
    f['k.signal_NET'] = enum_values(show(repos, KER, 'src/kernel/thread.unsafe.mln'), 'KernelSignal', 'thread.unsafe.mln')['NET']
    n = show(repos, OS_, 'src/net/net.unsafe.mln')
    for key in ('PREFIX_LENGTH', 'ARP_RETRY_TICKS', 'ARP_TRIES', 'PING_TIMEOUT_TICKS', 'FIRST_EPHEMERAL_PORT', 'FRAMES_PER_PASS', 'QUEUE_DEPTH'):
        f[f'os.{key}'] = number(n, rf'const i32 {key} = (\d+);', 'net.unsafe.mln')
    f['os.PINGS'] = number(n, r'Ping g_pings\[(\d+)\];', 'net.unsafe.mln')
    f['os.FIRST_TRY'] = number(n, r'used: true, ip: destination, tries: (\d+),', 'net.unsafe.mln')
    f['os.WAITS'] = number(n, r'ArpWait g_waits\[(\d+)\];', 'net.unsafe.mln')
    f['os.PORTS'] = number(n, r'UdpPort g_ports\[(\d+)\];', 'net.unsafe.mln')
    a = show(repos, OS_, 'src/net/arp.mln')
    f['arp.LIFETIME_TICKS'] = number(a, r'export const i32 LIFETIME_TICKS = (\d+);', 'arp.mln')
    f['arp.ENTRIES'] = number(a, r'ArpEntry entries\[(\d+)\];', 'arp.mln')
    f['arp.PACKET_LEN'] = number(a, r'export const i32 PACKET_LEN = (\d+);', 'arp.mln')
    e = show(repos, OS_, 'src/net/ethernet.mln')
    for key in ('HEADER_LEN', 'MIN_FRAME_LEN', 'MTU', 'TYPE_IPV4', 'TYPE_ARP'):
        f[f'eth.{key}'] = number(e, rf'export const i32 {key} = (0x[0-9A-Fa-f]+|\d+);', 'ethernet.mln')
    f['eth.FCS_LEN'] = number(e, r'without the (\d+)-byte FCS', 'ethernet.mln')
    ip = show(repos, OS_, 'src/net/ipv4.mln')
    f['ip.HEADER_LEN'] = number(ip, r'export const i32 HEADER_LEN = (\d+);', 'ipv4.mln')
    f['ip.DEFAULT_TTL'] = number(ip, r'const i32 DEFAULT_TTL = (\d+);', 'ipv4.mln')
    f['icmp.HEADER_LEN'] = number(show(repos, OS_, 'src/net/icmp.mln'), r'export const i32 HEADER_LEN = (\d+);', 'icmp.mln')
    p = show(repos, OS_, 'user/apps/ping.mln')
    f['ping.CLOCK_PER_TICK'] = number(p, r'const i32 CLOCK_PER_TICK = (\d+);', 'ping.mln')
    f['ping.TICKS_PER_SECOND'] = number(p, r'const i32 TICKS_PER_SECOND = (\d+);', 'ping.mln')
    if f['ping.CLOCK_PER_TICK'] != f['emu.CLOCK_UNITS']:
        raise SystemExit('ping.mln and the emulator disagree on the clock units in a tick')
    na = show(repos, '', 'contracts/myos/net-args.contract.mln')
    f['c.PING_DATA_LEN'] = number(na, r'export const i32 PING_DATA_LEN = (\d+);', 'net-args')
    f['c.UDP_DATA_MAX'] = number(na, r'export const i32 UDP_DATA_MAX = (\d+);', 'net-args')
    f['c.services'] = enum_values(show(repos, '', 'contracts/myos/services.contract.mln'), 'OsService', 'services.contract.mln')
    sc = show(repos, '', 'contracts/myos/syscall.contract.mln')
    f['c.syscalls'] = enum_values(sc, 'Syscall', 'syscall.contract.mln')
    f['c.process_signal_NET'] = enum_values(sc, 'ProcessSignal', 'syscall.contract.mln')['NET']
    f['c.net_errors'] = list(enum_values(na, 'NetError', 'net-args'))
    f['ping.DEFAULT_COUNT'] = number(p, r'i32 count = (\d+);', 'ping.mln')
    # the echo's identifier: the low bits of the pinging process's id, the same mask on the way out and back
    f['os.ID_MASK'] = number(n, r'EchoType::Request, \(i32\)owner & (0x[0-9A-Fa-f]+), sequence, data\);', 'net.unsafe.mln')
    if number(n, r'\(\(i32\)g_pings\[i\]\.owner & (0x[0-9A-Fa-f]+)\) == echo\.identifier', 'net.unsafe.mln') != f['os.ID_MASK']:
        raise SystemExit('net.unsafe.mln: ping and receive_echo_reply mask the identifier differently')
    # each header's fields, from the offset tables the protocol files document themselves with
    f['layout'] = {}
    for name, path in (('eth', 'src/net/ethernet.mln'), ('arp', 'src/net/arp.mln'), ('ip', 'src/net/ipv4.mln'), ('icmp', 'src/net/icmp.mln')):
        text = show(repos, OS_, path)
        table = text[text.index('offset  size  field'):]
        table = table[:table.index('\n *\n')]
        rows = [[int(m.group(1)), None if m.group(2) == '-' else int(m.group(2)), m.group(3).strip()]
                for m in re.finditer(r'^\s*\*\s+(\d+)\s+(\d+|-)\s+(\S.*)$', table, re.M)]
        if len(rows) < 3:
            raise SystemExit(f'{path}: its offset table moved; update record.py')
        f['layout'][name] = rows
    pair = show(repos, '', 'qa/runners/run_net_pair.py')
    f['run.host'] = re.search(r'"--net-udp-bind", f"([0-9.]+):\{port\}"', pair).group(1)
    f['run.timer_us'] = number(pair, r'"--timer-interval", "(\d+)"', 'run_net_pair.py')   # µs a tick
    f['run.machines'] = [[name, mac, int(port), int(peer)] for name, mac, port, peer in
                         re.findall(r'\("([AB])", "([0-9a-f:]{17})", (\d+), (\d+)\)', pair)]
    if len(f['run.machines']) != 2:
        raise SystemExit('run_net_pair.py: MACHINES is not two machines any more; update record.py')
    return f


# ---- the event, run ----

def boot_pair(raw: Path, build: Path, extra=lambda name: []):
    """A and B on their own copies of the build's disk, wired to each other, each card writing its capture."""
    ports = lab.e2e.free_ports(2)
    spec = {'A': (lab.A_MAC, ports[0], ports[1]), 'B': (lab.B_MAC, ports[1], ports[0])}
    machines, disks = {}, []
    try:
        for name, (mac, port, peer) in spec.items():
            disk = lab.copy_disk(build / 'disk.img', raw / f'{name}.img')
            disks.append(disk)
            machines[name] = lab.boot(name, disk, port, peer, mac, pcap=raw / f'{name}.pcap',
                                      firmware=build / 'firmware_linked.mbin', extra=extra(name))
    except BaseException:
        lab.close(machines, disks)
        raise
    return machines, disks, ports


def drive_event(raw: Path, profile: bool, f: dict) -> dict:
    """Types the ping on A with B listening; leaves the captures, timelines (and traces, profiles) in raw."""
    raw.mkdir(parents=True, exist_ok=True)
    for old in raw.glob('*'):
        if old.is_file():
            old.unlink()
    build = raw / 'build'
    if build.exists():
        shutil.rmtree(build)
    trace.copy_build(lab.BUILD, build)   # the images this run boots, so a rebuild meanwhile cannot change them
    variable = trace.thread_variable(build)
    extra = (lambda name: ['--profile', str(raw / f'{name}.profile-exit.json'), '--profile-thread-var', hex(variable)]) if profile else (lambda name: [])
    machines, disks, ports = boot_pair(raw, build, extra)
    a, b = machines['A'], machines['B']
    meta = {'line': LINE, 'ports': {'A': ports[0], 'B': ports[1]}, 'profile': profile,
            'date': datetime.datetime.now().astimezone().isoformat(timespec='seconds')}
    try:
        for m in (a, b):
            m.focus_terminal()
        typed_at = len(a.wait_until(lambda text: text.endswith('$ '), 'the prompt'))
        a.os._type(LINE)
        time.sleep(1.0)   # the line's echo drawn: both machines idle again
        for m in (a, b):
            _, before, after = lab.request(m, 'timeline.start', {})
            meta[f'timeline_{m.name}'] = [before, after]
            if profile:
                lab.request(m, 'profile.reset', {})
                lab.request(m, 'trace.start', {'all': True, 'interrupts': True, 'limit': 4_000_000})
        meta['enter'] = time.time()
        a.os._press('enter')
        # the four frames, seen in A's capture as the card writes it: nothing looks at A's screen meanwhile, since a
        # DOM snapshot would run the guest's automation thread in the middle of the event
        deadline = time.time() + 60
        while len(lab.pcap_records(raw / 'A.pcap')) < 4:
            if time.time() > deadline:
                raise SystemExit("A's capture never held the four frames")
            time.sleep(0.05)
        time.sleep(1.5)
        for m in (a, b):
            if profile:
                stopped, _, _ = lab.request(m, 'trace.stop', {})
                if stopped.get('truncated'):
                    raise SystemExit(f'{m.name}: the trace was cut short at {stopped["events"]} events')
                lab.request(m, 'trace.write', {'path': str(raw / f'{m.name}.trace.json')}, timeout=300)
                lab.request(m, 'profile.write', {'path': str(raw / f'{m.name}.profile.json')}, timeout=120)
            lab.request(m, 'timeline.write', {'path': str(raw / f'{m.name}.timeline.json')}, timeout=120)
            meta[f'ring_{m.name}'] = read_ring(m, build / 'kernel_linked.mbin.map', f['k.MAX_FRAME'], f['k.SLOTS'])
            # the timer's reading when the scheduler started: net.clock_now returns the timer less this
            meta[f'clock_base_{m.name}'] = lab.read_word(m, lab.symbol(build / 'kernel_linked.mbin.map', 'g_clock_base', 'scheduler'))
        text = a.wait_until(lambda t: lab.e2e.EXIT.search(t[typed_at:]) is not None, 'the end of the ping')
        body = text[typed_at:]
        meta['printed'] = body[len(LINE) + 1:lab.e2e.EXIT.search(body).start()] if body.startswith(LINE + '\n') else body
        meta['exit'] = lab.e2e.EXIT.search(body).group(0).split('\n')[0]
        for m in (a, b):
            done = lab.command(m, 'ip -s')
            meta[f'ip_s_{m.name}'] = done.output
    finally:
        logs = lab.close(machines, disks)
    for name, log in logs.items():
        found = lab.e2e.REPORT.search(log)
        meta[f'report_{name}'] = found.group(0) if found else None
        meta[f'boot_{name}'] = [line for line in log.splitlines() if line.startswith('net: ')]
    (raw / 'meta.json').write_text(json.dumps(meta, indent=1), encoding='utf-8')
    return meta


def read_ring(machine, kernel_map: Path, max_frame: int, slots: int) -> dict:
    """The driver's ring as the frames left it: head, count, each slot's length and its first bytes (a slot keeps
    its frame after pop until another comes)."""
    at = {name: lab.symbol(kernel_map, name, 'net') for name in ('g_slots', 'g_lengths', 'g_head', 'g_count')}
    lengths = lab.read_bytes(machine, at['g_lengths'], 4 * slots)
    out = {'head': lab.read_word(machine, at['g_head']), 'count': lab.read_word(machine, at['g_count']),
           'lengths': [int.from_bytes(lengths[i:i + 4], 'big') for i in range(0, 4 * slots, 4)], 'slots': {}, 'at': at}
    for slot, length in enumerate(out['lengths']):
        if length:
            out['slots'][str(slot)] = lab.read_bytes(machine, at['g_slots'] + slot * max_frame, min(length, 98)).hex()
    return out


# ---- the event, read ----

def timeline_events(path: Path):
    return [e for e in json.loads(path.read_text())['traceEvents'] if e.get('ph') != 'M']


def wall_of(events, pcap, mac: bytes):
    """Seconds since the epoch of a timeline's ts 0: from its 'net tx' marks and the frames its card sent (each mark
    comes just before the card's send, which the capture stamps)."""
    marks = [e['ts'] for e in events if e['name'] == 'net tx']
    sent = [t for t, frame in pcap if frame[6:12] == mac]
    if not marks or len(marks) != len(sent):
        raise SystemExit(f'{len(marks)} net tx marks and {len(sent)} frames sent do not pair up')
    offsets = [s - m / 1e6 for s, m in zip(sent, marks)]
    return sum(offsets) / len(offsets), max(offsets) - min(offsets)


def instr_clock(events):
    """(instructions, ts) points of a timeline, both ends of every span, sorted: to put a trace event (which has an
    instruction count) on the wall clock."""
    pts = []
    for e in events:
        n = (e.get('args') or {}).get('instrs')
        if n is None:
            continue
        pts.append((n, e['ts']))
        if e.get('ph') == 'X':
            pts.append((n, e['ts'] + e.get('dur', 0)))
    return sorted(pts)


def at_instr(pts, n, late=True):
    """The ts (µs) at instruction count n, linear between the timeline's points; at a run of equal counts (the CPU
    asleep), the end of the run when `late`."""
    import bisect
    keys = [p[0] for p in pts]
    hi = bisect.bisect_right(keys, n)
    lo = bisect.bisect_left(keys, n)
    if lo < hi:   # n is one of the points
        return pts[hi - 1][1] if late else pts[lo][1]
    if lo == 0:
        return pts[0][1]
    if lo >= len(pts):
        return pts[-1][1]
    (n0, t0), (n1, t1) = pts[lo - 1], pts[lo]
    return t0 + (t1 - t0) * (n - n0) / (n1 - n0)


def named(raw_trace, programs):
    """The trace with every address named: i (instructions from the start), c (clock), t (thread), p (program), k
    (kind), f (function, for enter and exit), and cause, syscall, service, from."""
    spaces = {s['space']: trace.identify(s, programs) for s in raw_trace['spaces']}
    start = raw_trace['started']['retired']
    out = []
    for e in raw_trace['events']:
        kind, space = e['kind'], e.get('space', 0)
        prog = 'kernel' if space == 0 else spaces.get(space, f'space {space:#x}')
        ev = {'i': e['retired'] - start, 'r': e['retired'], 'c': e['clock'], 't': e['thread'], 'p': prog, 'k': kind}
        if kind in ('enter', 'exit'):
            program = programs.get(prog)
            fn = program.function_at(e['pc']) if program else None
            ev['f'] = fn.name if fn else f"{e['pc']:#010x}"
        elif kind == 'irq':
            ev['cause'] = e['cause']
            if 'syscall' in e:
                ev['syscall'] = e['syscall']
                ev['arg'] = e.get('arg')
        elif kind == 'switch':
            ev['from'] = e['from']
        out.append(ev)
    return out


def calls_of(events):
    """Every call as (function, first instruction, last, depth, thread), each thread with a stack of its own."""
    stacks, out = defaultdict(list), []
    for ev in events:
        if ev['k'] == 'enter':
            stacks[ev['t']].append((ev['f'], ev['i']))
        elif ev['k'] == 'exit':
            st = stacks[ev['t']]
            while st:
                f, a = st.pop()
                if f == ev['f']:
                    out.append((f, a, ev['i'], len(st), ev['t']))
                    break
    return sorted(out, key=lambda c: (c[1], -c[2]))


def thread_names(events):
    """Each thread's name in the text: its program for a user thread, what it runs for a kernel thread."""
    seen = defaultdict(set)
    for ev in events:
        if ev['k'] == 'enter':
            seen[ev['t']].add(ev['p'] if ev['p'] != 'kernel' else ev['f'].split('.')[0])
    out = {'-1': 'idle'}
    for t, things in seen.items():
        if t < 0:
            continue
        users = [x for x in things if x in THREAD_NAMES and x not in ('net', 'compositor', 'shell', 'automation', 'idle')]
        if users:
            out[str(t)] = users[0]
        elif 'compositor' in things:
            out[str(t)] = 'compositor'
        elif 'shell' in things:
            out[str(t)] = 'shell'
        elif 'automation_ui' in things:
            out[str(t)] = 'automation'
        elif any(x == 'net' for x in things) and 'net_syscall' not in things:
            out[str(t)] = 'net'
    return out


def exclusive(calls, lo, hi, thread):
    """Instructions of each function inside [lo, hi] on one thread, its callees' left out; and its calls."""
    inside = [c for c in calls if lo <= c[1] and c[2] <= hi and c[4] == thread]
    own, count, incl = defaultdict(int), defaultdict(int), defaultdict(int)
    for f, a, b, d, t in inside:
        kids = sum(x[2] - x[1] for x in inside if x[3] == d + 1 and a <= x[1] and x[2] <= b)
        own[f] += (b - a) - kids
        count[f] += 1
        incl[f] += b - a
    return own, count, incl, inside


def shift_loops(image: bytes, base: int):
    """The kernel's one-bit shift loops, as the compiler writes `x << n` and `x >> n`: CMP, JZ, SHL or SHR, ADDIS,
    JMP back (opcodes in the top 6 bits, runtime/MyEmulator/src/instruction.rs). Their PCs, and those of the shifts."""
    op = lambda pc: struct.unpack_from('>I', image, pc - base)[0] >> 26 if 0 <= pc - base <= len(image) - 4 else None  # noqa: E731
    CMP, JZ, SHL, SHR, ADDIS, JMP = 0x07, 0x0E, 0x0B, 0x0C, 0x19, 0x0D
    loops, shifts = set(), set()
    for off in range(8, len(image) - 12, 4):
        pc = base + off
        if op(pc) in (SHL, SHR) and op(pc - 8) == CMP and op(pc - 4) == JZ and op(pc + 4) == ADDIS and op(pc + 8) == JMP:
            loops.update({pc - 8, pc - 4, pc, pc + 4, pc + 8})
            shifts.add(pc)
    return loops, shifts


def masm_loop(build: Path):
    """The lines of endian's be16 the compiler made of `(i32)p[0] << 8` (the build's own endian.unsafe.masm)."""
    path = lab.BUILD / 'system' / 'MyOS' / 'src' / 'net' / 'endian.unsafe.masm'
    lines = path.read_text().splitlines()
    start = next(i for i, l in enumerate(lines) if l.startswith('Bytes__be16:'))
    at = next(i for i in range(start, len(lines)) if lines[i].strip().startswith('; bitwise left shift'))
    load = max(i for i in range(start, at) if lines[i].strip().startswith('movi'))
    end = next(i for i in range(at, len(lines)) if lines[i].strip().startswith('mov r1, r4'))
    return [l.rstrip() for l in lines[load:end + 1] if l.strip()]


def frame_name(frame: bytes):
    kind = struct.unpack_from('!H', frame, 12)[0]
    if kind == 0x0806:
        return 'arp_request' if struct.unpack_from('!H', frame, 20)[0] == 1 else 'arp_reply'
    return 'echo_request' if frame[34] == 8 else 'echo_reply'


def per_frame(events, calls, names, tl, net_thread, frames_in):
    """For each frame a machine took in (in order), what its CPU did: the network interrupt, who had the CPU then,
    the switch to the network thread and why, the frame handled (receive), the reply sent, the end of the pass."""
    irqs = [ev for ev in events if ev['k'] == 'irq' and ev['cause'] & 1024]
    receives = [c for c in calls if c[0] == 'net.receive' and c[4] == net_thread]
    out = []
    for n, (irq, rec) in enumerate(zip(irqs, receives)):
        # the switch that gave the network thread the CPU before this frame was handled
        sw = [ev for ev in events if ev['k'] == 'switch' and ev['t'] == net_thread and irq['i'] <= ev['i'] <= rec[1]]
        sw = sw[-1] if sw else None
        ticks = [ev for ev in events if ev['k'] == 'irq' and ev['cause'] & 1 and irq['i'] < ev['i'] <= (sw['i'] if sw else rec[1])]
        owner = str(irq['t'])
        drain = next((c for c in calls if c[0] == 'net_device.drain_hw' and irq['i'] <= c[1] < (sw['i'] if sw else rec[1])), None)
        sends = [c for c in calls if c[0] == 'net_device.send' and rec[1] <= c[1] <= rec[2]]
        leave = next((ev for ev in events if ev['k'] == 'switch' and ev['from'] == net_thread and ev['i'] > rec[2]), None)
        reason = 'tick' if ticks else ('idle' if owner == '-1' else 'block')
        item = {'irq': irq['i'], 'irq_clock': irq['c'], 'owner': names.get(owner, owner), 'switch': sw['i'] if sw else None,
                'reason': reason, 'tick': ticks[-1]['i'] if ticks else None, 'drain': [drain[1], drain[2]] if drain else None,
                'receive': [rec[1], rec[2]], 'send': [sends[0][1], sends[0][2]] if sends else None,
                'leave': leave['i'] if leave else None, 'leave_to': names.get(str(leave['t']), str(leave['t'])) if leave else None}
        for key in ('irq', 'switch', 'tick', 'leave'):
            if item[key] is not None:
                item[key + '_ms'] = tl(item[key])
        item['receive_ms'] = [tl(rec[1]), tl(rec[2])]
        if item['send']:
            item['send_ms'] = tl(item['send'][0])
        out.append(item)
    return out


def bands_of(events, names, lo, hi, tl):
    """Who had the CPU from instruction lo to hi: [[from ms, to ms, name]], merged."""
    cur = None
    for ev in events:
        if ev['i'] > lo:
            break
        if ev['k'] == 'switch':
            cur = str(ev['t'])
    if cur is None:
        first = next((ev for ev in events if ev['k'] == 'switch'), None)
        cur = str(first['from']) if first else '-1'
    out, at = [], lo
    for ev in events:
        if ev['k'] != 'switch' or ev['i'] <= lo:
            continue
        if ev['i'] >= hi:
            break
        out.append([tl(at), tl(ev['i'], late=False), names.get(cur, cur)])
        cur, at = str(ev['t']), ev['i']
    out.append([tl(at), tl(hi), names.get(cur, cur)])
    merged = []
    for b in out:
        if merged and merged[-1][2] == b[2] and abs(merged[-1][1] - b[0]) < 1e-6:
            merged[-1][1] = b[1]
        elif b[1] - b[0] > 0:
            merged.append(b)
    return [[round(a, 4), round(b, 4), n] for a, b, n in merged]


def read_event(raw: Path, f: dict) -> dict:
    """Everything the chapter shows from the traced run."""
    meta = json.loads((raw / 'meta.json').read_text())
    build = raw / 'build'
    programs = trace.load_programs(build)
    macs = {'A': bytes.fromhex(lab.A_MAC.replace(':', '')), 'B': bytes.fromhex(lab.B_MAC.replace(':', ''))}
    pcaps = {m: lab.pcap_records(raw / f'{m}.pcap') for m in 'AB'}
    if len(pcaps['A']) != 4 or len(pcaps['B']) != 4:
        raise SystemExit(f'the captures hold {len(pcaps["A"])} and {len(pcaps["B"])} frames, not the four of one ping')
    t0 = pcaps['A'][0][0]   # the event's time 0: the ARP request leaving A
    ms = lambda wall: round((wall - t0) * 1000, 4)  # noqa: E731
    frames = []
    for n, (t, frame) in enumerate(pcaps['A']):
        sender = 'A' if frame[6:12] == macs['A'] else 'B'
        receiver = 'B' if sender == 'A' else 'A'
        other = pcaps[receiver][n]
        if other[1] != frame:
            raise SystemExit(f'frame {n}: what one card sent is not what the other took')
        sent = t if sender == 'A' else other[0]
        got = other[0] if sender == 'A' else t
        frames.append({'name': frame_name(frame), 'from': sender, 'to': receiver, 'len': len(frame), 'hex': frame.hex(),
                       'sent_ms': ms(sent), 'got_ms': ms(got)})
    out = {'date': meta['date'], 'line': meta['line'], 'ports': meta['ports'], 'frames': frames,
           'printed': meta['printed'].rstrip('\n').split('\n'), 'exit': meta['exit'],
           'ip_s': {m: meta[f'ip_s_{m}'].rstrip('\n').split('\n') for m in 'AB'},
           'boot': {m: meta[f'boot_{m}'] for m in 'AB'},
           'report': {m: lab.e2e.REPORT.search(meta[f'report_{m}']).groupdict() if meta.get(f'report_{m}') else None for m in 'AB'}}
    image = (build / 'kernel_linked.mbin').read_bytes()
    loops, shifts = shift_loops(image, 0x100000)
    kmap = build / 'kernel_linked.mbin.map'
    out['symbols'] = {k: lab.symbol(kmap, k) for k in ('g_tx', 'g_arp_tx', 'g_wait_frames', 'g_slots')}
    machines = {}
    for m in 'AB':
        tl_events = timeline_events(raw / f'{m}.timeline.json')
        base, spread = wall_of(tl_events, pcaps[m], macs[m])
        pts = instr_clock(tl_events)
        raw_trace = json.loads((raw / f'{m}.trace.json').read_text())
        events = named(raw_trace, programs)
        start = raw_trace['started']['retired']
        tl = lambda i, late=True, pts=pts, base=base, start=start: round(ms(base + at_instr(pts, i + start, late) / 1e6), 4)  # noqa: E731
        calls = calls_of(events)
        names = thread_names(events)
        net_thread = next(int(t) for t, n in names.items() if n == 'net')
        frames_in = [fr for fr in frames if fr['to'] == m]
        spans, begin = [], None
        for e in tl_events:
            if e['name'] == 'net rx':
                if e['ph'] == 'B':
                    begin = e['args']['instrs']
                elif begin is not None:
                    spans.append(e['args']['instrs'] - begin)
                    begin = None
        info = {'speed': [round(e['args']['M/s'], 2) for e in tl_events if e['name'] == 'guest M instrs/s'], 'rx_spans': spans,
                'align_us': round(spread * 1e6, 1), 'threads': names, 'net_thread': net_thread,
                'frames': per_frame(events, calls, names, tl, net_thread, frames_in)}
        # timer ticks on this machine, with the clock just before each
        info['ticks'] = [[ev['i'], ev['c'], tl(ev['i'])] for ev in events if ev['k'] == 'irq' and ev['cause'] & 1]
        lo = min([fr['irq'] for fr in info['frames']]) - 400_000
        hi = max([fr['leave'] or fr['receive'][1] for fr in info['frames']]) + 400_000
        machines[m] = {'info': info, 'events': events, 'calls': calls, 'tl': tl, 'lo': lo, 'hi': hi}
    # A: the ping program, NET_PING and NET_PING_RESULT, and the two readings of the clock
    A = machines['A']
    ev, calls, tl = A['events'], A['calls'], A['tl']
    svc = f['c.services']
    names = A['info']['threads']
    ping_thread = next(int(t) for t, n in names.items() if n == 'ping')
    sys_os = f['c.syscalls']['OS_CALL']
    oscalls = [e for e in ev if e['k'] == 'irq' and e.get('syscall') == sys_os and e['t'] == ping_thread]
    by_service = defaultdict(list)
    for e in oscalls:
        by_service[e['arg']].append(e['i'])
    first = lambda fn, lo=0, hi=10**12: next((c for c in calls if c[0] == fn and lo <= c[1] <= hi), None)  # noqa: E731
    ping_call = first('net.ping')
    ask = {'net_info': by_service.get(svc['NET_INFO'], [None])[0], 'net_ping': by_service.get(svc['NET_PING'], [None])[0],
           'results': by_service.get(svc['NET_PING_RESULT'], []), 'ping': [ping_call[1], ping_call[2]]}
    steps = {}
    for fn in ('net.routable', 'net.find_ping', 'ipv4.write_header', 'icmp.write_echo', 'net.clock_now', 'net.send_ip', 'ArpCache.lookup',
               'Bytes.put_bytes', 'net.send_arp_request', 'net_device.send', 'net.wake_thread'):
        c = first(fn, ping_call[1], ping_call[2])
        if c:
            steps[fn] = [c[1], c[2]]
    ask['steps'] = steps
    handle = first('net_syscall.handle', ask['net_ping'])
    ask['handle'] = [handle[1], handle[2]]
    result0 = first('net.ping_result', ask['results'][0])
    ask['result0'] = [result0[1], result0[2]]
    arm = first('net_syscall.arm_for', ask['results'][0])
    ask['arm'] = [arm[1], arm[2]]
    # ping sleeps in WAIT_NOTIFICATION; a tick may take the CPU from it before it gets there (preempted)
    sys_wait = f['c.syscalls']['WAIT_NOTIFICATION']
    wait = next(e for e in ev if e['k'] == 'irq' and e.get('syscall') == sys_wait and e['t'] == ping_thread and e['i'] > ask['results'][0])
    ask['wait'] = wait['i']
    taken = next((e for e in ev if e['k'] == 'switch' and e['from'] == ping_thread and ask['results'][0] < e['i'] < wait['i']), None)
    if taken:
        back = next(e for e in ev if e['k'] == 'switch' and e['t'] == ping_thread and e['i'] > taken['i'])
        ask['preempted'] = {'out': taken['i'], 'to': names.get(str(taken['t']), str(taken['t'])), 'back': back['i'],
                            'by_tick': any(t[0] <= taken['i'] and t[0] > ask['results'][0] for t in A['info']['ticks']),
                            'out_ms': tl(taken['i']), 'back_ms': tl(back['i'])}
    sleep = next(e for e in ev if e['k'] == 'switch' and e['from'] == ping_thread and e['i'] > wait['i'])
    ask['sleep'] = sleep['i']
    ask['sleep_to'] = names.get(str(sleep['t']), str(sleep['t']))
    wake = next(e for e in ev if e['k'] == 'switch' and e['t'] == ping_thread and e['i'] > sleep['i'])
    ask['wake'] = wake['i']
    ask['wake_from'] = names.get(str(wake['from']), str(wake['from']))
    # the reply's news (net.tell, in the network thread), and a tick between it and ping's getting the CPU, if any
    told = next((c for c in calls if c[0] == 'net.tell' and sleep['i'] < c[1] < wake['i']), None)
    ask['told'] = told[1] if told else None
    ask['wake_tick'] = next((t[0] for t in reversed(A['info']['ticks']) if (told[1] if told else sleep['i']) < t[0] <= wake['i']), None)
    ask['result1'] = [x for x in [first('net.ping_result', ask['results'][-1])] if x][0][1:3]
    exits = [e for e in ev if e['k'] == 'enter' and e['f'] == 'net_syscall.process_gone']
    ask['gone'] = exits[0]['i'] if exits else None
    for key in ('net_info', 'net_ping', 'wait', 'sleep', 'told', 'wake', 'wake_tick', 'gone'):
        if ask.get(key) is not None:
            ask[key + '_ms'] = tl(ask[key])
    ask['result0_ms'] = tl(ask['results'][0])
    ask['arm_ms'] = tl(ask['arm'][0])
    ask['ping_ms'] = [tl(ask['ping'][0]), tl(ask['ping'][1])]
    # the clock, as net.clock_now read it: TIMER_ADDR through mem.read_word inside scheduler.charge_elapsed
    reads = []
    for c in [c for c in calls if c[0] == 'net.clock_now']:
        rd = next(e for e in ev if e['k'] == 'enter' and e['f'] == 'mem.read_word' and c[1] <= e['i'] <= c[2])
        reads.append({'i': rd['i'], 'clock': rd['c'], 'ms': tl(rd['i']), 'thread': names.get(str(rd['t']))})
    clock = {'sent': reads[0], 'reply': reads[-1], 'rtt_units': reads[-1]['clock'] - reads[0]['clock'], 'base': meta.get('clock_base_A')}
    if clock['base'] is None:
        raise SystemExit('meta.json has no g_clock_base for A: record the ping again (--event-only)')
    for r in (clock['sent'], clock['reply']):
        r['kernel'] = (r['clock'] - clock['base']) & 0xFFFFFFFF   # what clock_now returned: sent_clock, and the reply's

    clock['ticks_between'] = [t for t in A['info']['ticks'] if reads[0]['i'] < t[0] < reads[-1]['i']]
    clock['ticks_before'] = [t for t in A['info']['ticks'] if t[0] <= reads[0]['i']][-1:]
    out['ask'] = ask
    out['clock'] = clock
    # B: the echo, by function and by stage
    B = machines['B']
    bf = B['info']['frames']
    echo = next(fr for fr, x in zip(bf, [fr for fr in frames if fr['to'] == 'B']) if x['name'] == 'echo_request')
    arpf = next(fr for fr, x in zip(bf, [fr for fr in frames if fr['to'] == 'B']) if x['name'] == 'arp_request')
    own, count, incl, inside = exclusive(B['calls'], echo['receive'][0], echo['receive'][1], B['info']['net_thread'])
    total = echo['receive'][1] - echo['receive'][0]
    arp_own, _, _, _ = exclusive(B['calls'], arpf['receive'][0], arpf['receive'][1], B['info']['net_thread'])
    prof = json.loads((raw / 'B.profile.json').read_text())
    kern = programs['kernel']
    hits, loop_hits, shift_hits = defaultdict(int), defaultdict(int), defaultdict(int)
    for h in prof['pc_hits']:
        if h['space'] != 0:
            continue
        fn = kern.function_at(h['pc'])
        name = fn.name if fn else hex(h['pc'])
        hits[name] += h['hits']
        if h['pc'] in loops:
            loop_hits[name] += h['hits']
        if h['pc'] in shifts:
            shift_hits[name] += h['hits']
    in_loops, in_shifts, check, loops_by_fn = 0.0, 0.0, {}, {}
    for fn, n in own.items():
        if loop_hits.get(fn):
            # what this function retired in the window is the ARP's and the echo's: the trace and the profile agree
            check[fn] = [hits[fn], n + arp_own.get(fn, 0)]
            in_loops += n * loop_hits[fn] / hits[fn]
            in_shifts += n * shift_hits[fn] / hits[fn]
            loops_by_fn[fn] = round(n * loop_hits[fn] / hits[fn])
    if any(a != b for a, b in check.values()):
        raise SystemExit(f'the profile and the trace disagree on what the shift loops took: {check}')
    # by stage: each call under receive() counts, callees and all, toward the first stage whose function it is
    buckets = [('eth', ['ethernet.parse', 'MacAddr.eq', 'MacAddr.is_broadcast']), ('ip', ['ipv4.parse', 'net.host_address']),
               ('icmp', ['icmp.parse_echo']),
               ('reply', ['ethernet.write_header', 'ipv4.write_header', 'icmp.write_echo', 'net.unicast', 'net.tx_frame', 'ipv4.next_identification']),
               ('send', ['net.transmit_ip'])]
    owner = {fn: key for key, fns in buckets for fn in fns}
    stages = defaultdict(int)
    open_until = []
    for fn, a, b, d, t in inside:
        open_until = [x for x in open_until if x > a]
        if open_until:
            continue
        if fn in owner:
            stages[owner[fn]] += b - a
            open_until.append(b)
    stages = [[key, stages[key]] for key, _ in buckets]
    stages.append(['rest', total - sum(n for _, n in stages)])
    words = sum(1 for c in inside if c[0] == 'checksum.add_word')
    sums = [[c[1], c[2], c[2] - c[1]] for c in inside if c[0] == 'checksum.compute']
    out['echo_cost'] = {
        'total': total, 'arp_total': arpf['receive'][1] - arpf['receive'][0],
        'leaves': sorted([[fn, n, count[fn]] for fn, n in own.items()], key=lambda x: -x[1]),
        'stages': stages, 'shift_loops': round(in_loops), 'shift_instrs': round(in_shifts), 'words': words,
        'checksums': sums, 'be16_calls': count.get('Bytes.be16', 0), 'holds_calls': count.get('Bytes.holds', 0),
        'be16_inclusive': incl.get('Bytes.be16', 0), 'loops_by_fn': loops_by_fn,
        'checked': check,
    }
    out['masm_shift'] = masm_loop(build)
    out['ring'] = {m: meta[f'ring_{m}'] for m in 'AB'}
    for m in 'AB':
        info = machines[m]['info']
        lo, hi = machines[m]['lo'], machines[m]['hi']
        info['bands'] = bands_of(machines[m]['events'], info['threads'], lo, hi, machines[m]['tl'])
        info['window'] = [machines[m]['tl'](lo), machines[m]['tl'](hi)]
    # A's CPU around the ping: from NET_INFO to the program's end, and B's over the same wall time
    a_lo, a_hi = ask['net_info'] - 50_000, (ask['gone'] or ask['wake'] + 400_000) + 50_000
    machines['A']['info']['bands'] = bands_of(A['events'], A['info']['threads'], a_lo, a_hi, A['tl'])
    machines['A']['info']['window'] = [A['tl'](a_lo), A['tl'](a_hi)]
    out['machines'] = {m: machines[m]['info'] for m in 'AB'}
    return out


def read_plain(raw: Path) -> dict:
    """The same ping without the profiler: what it printed, each frame's handling in instructions, the speed."""
    meta = json.loads((raw / 'meta.json').read_text())
    out = {'printed': meta['printed'].rstrip('\n').split('\n'), 'date': meta['date']}
    pc = {m: lab.pcap_records(raw / f'{m}.pcap') for m in 'AB'}
    out['rtt_wall_ms'] = round((pc['A'][3][0] - pc['A'][0][0]) * 1000, 3)
    for m in 'AB':
        ev = timeline_events(raw / f'{m}.timeline.json')
        spans, begin = [], None
        for e in ev:
            if e['name'] == 'net rx':
                if e['ph'] == 'B':
                    begin = e['args']['instrs']
                elif begin is not None:
                    spans.append(e['args']['instrs'] - begin)
                    begin = None
        out[m] = {'rx_spans': spans, 'speed': [round(e['args']['M/s'], 2) for e in ev if e['name'] == 'guest M instrs/s']}
    return out


# ---- one frame's hold, the flood, the exercises ----

def holds(raw: Path) -> dict:
    """An echo request of 98 bytes, then one of 1514, from this script to A: the 'net rx' span of each on A's
    timeline (interrupts are held for all of it), and whether a timer interrupt came inside it."""
    raw.mkdir(parents=True, exist_ok=True)
    disk = lab.copy_disk(lab.BUILD / 'disk.img', raw / 'A.img')
    port, peer = lab.e2e.free_ports(2)
    host = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    host.bind(('127.0.0.1', peer))
    host.settimeout(20)
    machines = {}
    sizes = [56, 1472]   # data bytes: frames of 98 and 1514 bytes
    try:
        machines['A'] = a = lab.boot('A', disk, port, peer, lab.A_MAC)
        a.focus_terminal()
        lab.request(a, 'timeline.start', {})
        for n, size in enumerate(sizes):
            request = lab.e2e.host_echo(n + 1, bytes(i % 256 for i in range(size)), n + 1)
            host.sendto(request, ('127.0.0.1', port))
            reply, _ = host.recvfrom(2048)
            if reply[34] != 0 or reply[42:] [:size] != request[42:][:size]:
                raise SystemExit('A did not answer the echo request')
            time.sleep(0.5)
        lab.request(a, 'timeline.write', {'path': str(raw / 'A.timeline.json')})
    finally:
        host.close()
        lab.close(machines, [disk])
    ev = timeline_events(raw / 'A.timeline.json')
    spans, begin = [], None
    for e in ev:
        if e['name'] == 'net rx':
            if e['ph'] == 'B':
                begin = e
            elif begin is not None:
                spans.append((begin['args']['instrs'], e['args']['instrs'], begin['ts'], e['ts']))
                begin = None
    timers = [e['args']['instrs'] for e in ev if e['name'] == 'irq timer']
    out = []
    for (a, b, ta, tb), size in zip(spans, sizes):
        after = min((t for t in timers if t >= b), default=None)
        out.append({'frame': size + 42, 'instrs': b - a, 'ms': round((tb - ta) / 1000, 3),
                    'timers_inside': sum(1 for t in timers if a < t < b), 'next_timer_after': after - b if after else None})
    return {'echoes': out}


def e2e_line(raw: Path) -> dict:
    """The network E2E test, as `make net-test` runs it after the build, with its folders under raw."""
    e2e = lab.e2e
    e2e.SCRATCH = raw / 'e2e'
    e2e.ARTIFACTS = raw / 'e2e-out'
    started = time.time()
    printed = io.StringIO()
    argv = sys.argv
    sys.argv = ['net_e2e_test.py']
    try:
        with contextlib.redirect_stdout(printed):
            code = e2e.main()
    finally:
        sys.argv = argv
    return {'code': code, 'lines': printed.getvalue().rstrip('\n').split('\n'), 'seconds': round(time.time() - started)}


def strip_paths(value):
    """No absolute path of this machine in what the page embeds."""
    if isinstance(value, str):
        return value.replace(str(ROOT) + '/', '').replace(str(Path.home()), '~')
    if isinstance(value, list):
        return [strip_paths(v) for v in value]
    if isinstance(value, dict):
        return {k: strip_paths(v) for k, v in value.items()}
    return value


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--raw', action='store_true', help='only re-read the last runs, kept in build/tmp/learn-network/record')
    ap.add_argument('--no-e2e', action='store_true', help='leave out the network E2E test (it takes about a minute)')
    ap.add_argument('--event-only', action='store_true', help='run the ping again (traced and plain); re-read the rest')
    ap.add_argument('--only', default='', help='run these parts again, comma-separated (event, holds, flood, try, e2e); re-read the rest')
    args = ap.parse_args()
    only = {x.strip() for x in args.only.split(',') if x.strip()} | ({'event'} if args.event_only else set())
    if only - {'event', 'holds', 'flood', 'try', 'e2e'}:
        raise SystemExit(f'--only: no part {sorted(only - {"event", "holds", "flood", "try", "e2e"})}')
    began = time.time()
    repos = pins()
    f = facts(repos)
    code = cut(EXCERPTS, repos)
    import flood as flood_lab  # noqa: E402
    import try_ping  # noqa: E402
    RAW.mkdir(parents=True, exist_ok=True)
    kept = RAW / 'runs.json'
    if args.raw or only:
        runs = json.loads(kept.read_text())
        if 'event' in only:
            print('the ping, traced ...', flush=True)
            drive_event(RAW / 'event', True, f)
            print('the ping, plain ...', flush=True)
            drive_event(RAW / 'plain', False, f)
        if 'holds' in only:
            print('one frame held ...', flush=True)
            runs['holds'] = holds(RAW / 'holds')
        if 'flood' in only:
            print('the flood, as built and old ...', flush=True)
            runs['flood'] = {'built': flood_lab.run(old=False, quiet=True), 'old': flood_lab.run(old=True, quiet=True)}
        if 'try' in only:
            print('the exercise ...', flush=True)
            runs['try'] = try_ping.run(quiet=True)
        if 'e2e' in only:
            print('the network E2E test ...', flush=True)
            runs['e2e'] = e2e_line(RAW)
        if only:
            kept.write_text(json.dumps(runs), encoding='utf-8')
    else:
        runs = {}
        print('the ping, traced ...', flush=True)
        drive_event(RAW / 'event', True, f)
        print('the ping, plain ...', flush=True)
        drive_event(RAW / 'plain', False, f)
        print('one frame held ...', flush=True)
        runs['holds'] = holds(RAW / 'holds')
        print('the flood, as built and old ...', flush=True)
        runs['flood'] = {'built': flood_lab.run(old=False, quiet=True), 'old': flood_lab.run(old=True, quiet=True)}
        print('the exercise ...', flush=True)
        runs['try'] = try_ping.run(quiet=True)
        if not args.no_e2e:
            print('the network E2E test ...', flush=True)
            runs['e2e'] = e2e_line(RAW)
        runs['record_seconds'] = round(time.time() - began)   # what a whole recording takes, kept with its runs
        kept.write_text(json.dumps(runs), encoding='utf-8')
    event = read_event(RAW / 'event', f)
    out = {
        'title': 'ネットワーク：読むコードと、追う ping 1 回',
        'sources': sources(repos, '', KER, OS_, STD, EMU),
        'code': code,
        'facts': f,
        'event': event,
        'plain': read_plain(RAW / 'plain'),
        'tcpdump': lab.tcpdump(RAW / 'event' / 'A.pcap', '-n', '-e', '-vv'),
        **runs,
    }
    if 'e2e' not in out:
        old = OUT / 'chapter.json'
        if old.exists():
            out['e2e'] = json.loads(old.read_text()).get('e2e')
    out = strip_paths(out)
    OUT.mkdir(exist_ok=True)
    (OUT / 'chapter.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    size = (OUT / 'chapter.json').stat().st_size
    print(f"wrote {OUT / 'chapter.json'} ({size:,} bytes): {len(code)} excerpts; printed {event['printed'][1]!r}; "
          f"echo on B {event['echo_cost']['total']:,} instructions, {event['echo_cost']['shift_loops']:,} in shift loops")


if __name__ == '__main__':
    main()
