"""Records what the chapter 「要求と返事」 shows: the code it reads, the request it follows, and the words that request
left in the machine.

The code is cut from the commits the root pins (git show, not the working tree), by what the lines say, with
_course/excerpts.py, so the excerpts follow the code when it moves; a marker that no longer matches stops this.

The event is the whole map's run (docs/atlas/pages/whole/data/films.json, record_films.py): x typed into the Editor,
and the request that put * in its title, from the call that made it to the frame that showed it. films.json has the
calls and their instructions; it has no words. So this runs the same scene again (the build's images on a copy of its
disk, the Editor raised, its text clicked, x typed with every call traced, as record_films.py does), checks that this
run made the same request with the same calls, and then, with the guest standing still, reads physical memory with
myemu's memory.read (no MMU walk, nothing changes): the kernel's channel table (ipc.g_channels) and the rings of the
request channel and of the Editor's reply channel (ipc.g_ring), whose slots keep the last message they held; the
Editor's gateway slot (request_gateway.gateway_slots) and its staging buffers; and, through the Editor's own page
tables, the Editor's instance (runtime.current_owner), whose title the request carried, and the "" its form starts
with (runtime_ui_request's LUI and ADDIS, read from editor.mbin).

    python3 docs/atlas/pages/learn-requests/record.py              # about 30 seconds: runs the system three times
    python3 docs/atlas/pages/learn-requests/record.py --keep DIR   # and keep the raw run (trace, machine) in DIR
    python3 docs/atlas/pages/learn-requests/record.py --raw DIR    # only re-read a kept run
    python3 docs/atlas/pages/learn-requests/record.py --ring       # boot, type x, print the rings the request went by

It also runs the chapter's third exercise, ask.py, as a reader runs it: once as it is, once with S0 changed, and keeps
what each printed (exercise.json next to a kept run).
"""
from __future__ import annotations

import argparse
import datetime
import json
import re
import shutil
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / 'data'
WHOLE = HERE.parent / 'whole'
SANDBOX = ROOT / 'build' / 'course-sandbox' / 'learn-requests'
sys.path.insert(0, str(HERE.parent / '_course'))
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
sys.path.insert(0, str(WHOLE))
sys.dont_write_bytecode = True
from excerpts import cut, pins, show, sources  # noqa: E402
from myprofiler import session, trace  # noqa: E402

MYEMU = ROOT / 'runtime' / 'MyEmulator' / 'target' / 'release' / 'myemu'
PAGE = 4096
V = 0x01
# request_gateway.GatewaySlot, a word a field (gateway.unsafe.mln); the table's size in the map is checked against it
SLOT_FIELDS = ['reply_ch', 'event_ch', 'events_bound', 's0', 's1', 'out', 'out_user', 'out_cap', 'result', 'result_user',
               'result_size', 'pending']
GATEWAY_SLOTS = 16
# ipc.Channel: used, head, tail, a word each
CHANNEL_WORDS = 3
# where Editor.view_update finds the title in the Editor's state: `addis r1, 44` before Text<48>.as_str (the Editor's
# .dom.masm); a Text's bytes come first and its length after them (MyStdLib text/text.unsafe.mln)
TITLE_OFFSET = 44

# id: (repository, file, [pieces], language); the pieces are _course/excerpts.py's.
EMU, KER, OS_, SDK, STD = 'runtime/MyEmulator', 'system/MyKernel', 'system/MyOS', 'system/MyAppFramework', 'toolchain/MyStdLib'
EXCERPTS = {
    # 1: the title, and who holds it
    'ed.retitle': (OS_, 'src/apps/editor.dom.mln', [('lines', 'struct Editor {', 'Text<48> title;'),
                                                    ('lines', '<Window title={e.title}', '<Window title={e.title}'),
                                                    ('fn', 'void (borrow Editor e) retitle()'), ('fn', 'void (borrow Editor e) edited()')], 'mln'),
    'sdk.title': (SDK, 'src/elements.mln', [('fn', 'void send_text(NodeId id, str value)'), ('fn', 'export void Window_title(i32 slot, str value)')], 'mln'),
    'sdk.changed': (SDK, 'src/runtime/runtime.unsafe.mln', [('fn', 'export bool text_changed(i32 slot, str value)')], 'mln'),
    # 2: the form
    'c.request': ('', 'contracts/myapp/message.contract.mln', [('lines', 'export enum RequestDomain {', '}'), ('lines', 'export struct Request {', '};')], 'mln'),
    'c.uiop': ('', 'contracts/myapp/ui.contract.mln', [('lines', 'export enum UiOp {', 'TEXT_COPY,')], 'mln'),
    'sdk.request': (SDK, 'src/runtime/runtime.unsafe.mln', [('fn', 'export Request ui_request(i32 op)'), ('fn', 'export RequestStatus send(borrow Request request)'),
                                                            ('fn', 'export void put_s0(borrow Request request, str s)')], 'mln'),
    'sdk.transport': (SDK, 'src/runtime/transport.unsafe.mln', [('fn', 'i32 service_value(i32 service_number, i32 args)'), ('fn', 'export i32 request(borrow Request m)')], 'mln'),
    'std.os_call': (STD, 'platform/myos/syscall.masm', [('lines', '; SyscallStatus os_call(', 'mov pc, lr')], 'masm'),
    # 3: the door, and where it leads
    'c.syscall': ('', 'contracts/myos/syscall.contract.mln', [('lines', 'export enum Syscall {', 'WAIT_NOTIFICATION, //')], 'mln'),
    'c.services': ('', 'contracts/myos/services.contract.mln', [('lines', 'export enum OsService {', 'POLL,')], 'mln'),
    'k.dispatch': (KER, 'src/kernel/syscall.unsafe.mln', [('lines', 'export Result<DispatchOutcome, SyscallError> dispatch(i32 sp) {', 'user_access.begin();'),
                                                          ('lines', 'if (sys_nr == Syscall::OS_CALL) {', 'return Ok(outcome);')], 'mln'),
    'k.set_os_handler': (KER, 'src/kernel/syscall.unsafe.mln', [('lines', 'Result<i32, OsServiceError> no_os_services(', '}'),
                                                                ('lines', 'g_os_handler = no_os_services;', 'g_os_handler = no_os_services;'),
                                                                ('fn', 'export void set_os_handler(')], 'mln'),
    'os.router': (OS_, 'src/syscall/router.unsafe.mln', [('fn', 'Result<i32, OsServiceError> handle(Pid pid, i32 service, UserAddress args)'), ('fn', 'export void init()')], 'mln'),
    # 4: copied in
    'os.gw_request': (OS_, 'src/ipc/gateway.unsafe.mln', [('fn', 'export bool request(Pid pid, UserAddress user_request)')], 'mln'),
    'os.gw_read': (OS_, 'src/ipc/gateway.unsafe.mln', [('fn', 'bool read_user_request(Pid caller, UserAddress user_request, Request *request)')], 'mln'),
    'k.user_access': (KER, 'src/kernel/user_access.unsafe.mln', [('fn', 'export bool check(Pid pid, UserAddress addr, i32 length, UserAccess access)'),
                                                                 ('fn', 'bool copy(Pid pid, UserAddress user, char *kernel, i32 length, UserAccess access)')], 'mln'),
    'os.gw_strings': (OS_, 'src/ipc/gateway.unsafe.mln', [('lines', 'i32 S0_CAP = 1024;', 'i32 S1_CAP'), ('fn', 'bool copy_request_strings(Pid caller, i32 slot_index, Request *request)')], 'mln'),
    'os.copy_view': (OS_, 'src/syscall/user_memory.unsafe.mln', [('fn', 'export bool copy_in_view(Pid caller, UserAddress user, i32 length, char *dst, i32 cap)')], 'mln'),
    'os.gw_stage': (OS_, 'src/ipc/gateway.unsafe.mln', [('lines', 'i32 RESULT_CAP = 64;', 'i32 RESULT_CAP = 64;'),
                                                        ('lines', 'if (request->result_out != 0 && request->result_size > 0) {', 'return true;')], 'mln'),
    # 5: the envelope and the ring
    'os.words': (OS_, 'src/ipc/channel.unsafe.mln', [('lines', 'enum RequestWord {', 'export const i32 REQUEST_WORD_COUNT')], 'mln'),
    'os.submit': (OS_, 'src/ipc/channel.unsafe.mln', [('fn', 'export bool submit(Request *request, ChannelId reply_channel)')], 'mln'),
    'k.ring': (KER, 'src/kernel/ipc.unsafe.mln', [('lines', 'export const i32 MSG_WORDS = 24;', 'i32 g_ring[30720];'), ('fn', 'export bool send(ChannelId ch, i32 *words)')], 'mln'),
    'k.notify_armed': (KER, 'src/kernel/scheduler.unsafe.mln', [('lines', 'export void notify_armed(i32 mask)', 'export void notify_armed(i32 mask)')], 'mln'),
    'k.signals': (KER, 'src/kernel/thread.unsafe.mln', [('lines', 'export enum KernelSignal {', '}')], 'mln'),
    'c.signals': ('', 'contracts/myapp/message.contract.mln', [('lines', 'export enum TransportSignal {', '}')], 'mln'),
    'k.wait': (KER, 'src/kernel/scheduler.unsafe.mln', [('fn', 'export i32 wait_notification(i32 sp, i32 mask, i32 *notification_out)')], 'mln'),
    # 6: the server
    'os.wake_bits': (OS_, 'src/ui/compositor.unsafe.mln', [('lines', "// What wakes the loop: input, a process ending, and SERVICE", 'i32 WAKE_BITS =')], 'mln'),
    'os.pass': (OS_, 'src/ui/compositor.unsafe.mln', [('lines', 'export void run() {', 'scheduler.arm_notification(WAKE_BITS);'),
                                                      ('lines', 'timeline.begin("requests");', 'timeline.end("requests");'),
                                                      ('lines', 'if (served) { g_paint_deferred++; }', 'present_frame();', 2),
                                                      ('lines', 'i32 woke = scheduler.await_notification(WAKE_BITS, deadline);', 'i32 woke = scheduler.await_notification(WAKE_BITS, deadline);')], 'mln'),
    'os.boot_wire': (OS_, 'src/boot/main.unsafe.mln', [('lines', 'request_channel.init();', 'os_call_router.init();')], 'mln'),
    'os.serve': (OS_, 'src/ipc/channel.unsafe.mln', [('fn', 'export bool serve()')], 'mln'),
    'k.recv': (KER, 'src/kernel/ipc.unsafe.mln', [('fn', 'export bool recv(ChannelId ch, i32 *out)')], 'mln'),
    # 7: the DOM
    'os.handle': (OS_, 'src/ui/protocol.unsafe.mln', [('fn', 'export RequestStatus handle(Request *m)'),
                                                      ('lines', 'RequestStatus run_request(Request *m) {', 'if (op == UiOp::SET_TEXT)'),
                                                      ('lines', 'void set_text(NodeId id, char *s)', 'void set_text(NodeId id, char *s)')], 'mln'),
    'os.owns': (OS_, 'src/ui/dom/dom.mln', [('fn', 'export bool owns(Pid owner, NodeId id)')], 'mln'),
    'os.dom_set_text': (OS_, 'src/ui/dom/dom.mln', [('fn', 'Blob replaced_text(Blob old, str text)'), ('fn', 'export void set_text(NodeId id, str text)')], 'mln'),
    # 8: the reply
    'k.notify_pid': (KER, 'src/kernel/scheduler.unsafe.mln', [('fn', 'export void notify_pid(Pid pid, i32 mask)')], 'mln'),
    'k.notify': (KER, 'src/kernel/thread.unsafe.mln', [('fn', 'export void notify(i32 slot, i32 mask)')], 'mln'),
    'os.gw_reply': (OS_, 'src/ipc/gateway.unsafe.mln', [('fn', 'export bool reply(Pid pid, UserAddress user_out)')], 'mln'),
}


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


def struct_fields(text, name, where):
    body = re.search(r'struct\s+' + name + r'\s*\{(.*?)\};', re.sub(r'//[^\n]*', '', text), re.S)
    if not body:
        raise SystemExit(f'{where}: no struct {name}')
    return [re.split(r'[\s*]+', line.strip().rstrip(';'))[-1] for line in body.group(1).split(';') if line.strip()]


def number(text, pattern, where):
    m = re.search(pattern, text)
    if not m:
        raise SystemExit(f'{where}: no {pattern!r}')
    return int(m.group(1), 0)


def facts(repos):
    """The numbers the chapter reads from the code, at the pinned commits."""
    c = {}
    message = show(repos, '', 'contracts/myapp/message.contract.mln')
    c['request_fields'] = struct_fields(message, 'Request', 'message.contract.mln')
    c['domain'] = enum_values(message, 'RequestDomain', 'message.contract.mln')
    c['status'] = enum_values(message, 'RequestStatus', 'message.contract.mln')
    c['transport_signal'] = enum_values(message, 'TransportSignal', 'message.contract.mln')
    c['ui_op'] = enum_values(show(repos, '', 'contracts/myapp/ui.contract.mln'), 'UiOp', 'ui.contract.mln')
    c['services'] = enum_values(show(repos, '', 'contracts/myos/services.contract.mln'), 'OsService', 'services.contract.mln')
    sysc = show(repos, '', 'contracts/myos/syscall.contract.mln')
    c['syscalls'] = enum_values(sysc, 'Syscall', 'syscall.contract.mln')
    c['syscall_status'] = enum_values(sysc, 'SyscallStatus', 'syscall.contract.mln')
    channel = show(repos, OS_, 'src/ipc/channel.unsafe.mln')
    c['request_words'] = list(enum_values(channel, 'RequestWord', 'channel.unsafe.mln'))
    c['REQUEST_WORD_COUNT'] = enum_values(channel, 'RequestWord', 'channel.unsafe.mln')['REPLY_CHANNEL']
    if not re.search(r'REQUEST_WORD_COUNT\s*=\s*RequestWord::REPLY_CHANNEL', channel):
        raise SystemExit('channel.unsafe.mln: REQUEST_WORD_COUNT is no longer RequestWord::REPLY_CHANNEL')
    if c['request_words'][:c['REQUEST_WORD_COUNT']] != [f.upper() for f in c['request_fields']]:
        raise SystemExit(f'the wire order {c["request_words"]} is not the contract\'s Request {c["request_fields"]}')
    ipc = show(repos, KER, 'src/kernel/ipc.unsafe.mln')
    c['MSG_WORDS'] = number(ipc, r'MSG_WORDS\s*=\s*(\d+);', 'ipc.unsafe.mln')
    c['SLOTS'] = number(ipc, r'\bSLOTS\s*=\s*(\d+);', 'ipc.unsafe.mln')
    c['CHANNELS_MAX'] = number(ipc, r'CHANNELS_MAX\s*=\s*(\d+);', 'ipc.unsafe.mln')
    gw = show(repos, OS_, 'src/ipc/gateway.unsafe.mln')
    for k in ('S0_CAP', 'S1_CAP', 'OUT_CAP', 'RESULT_CAP'):
        c[k] = number(gw, r'\b' + k + r'\s*=\s*(\d+);', 'gateway.unsafe.mln')
    if struct_fields(gw, 'GatewaySlot', 'gateway.unsafe.mln') != SLOT_FIELDS:
        raise SystemExit('GatewaySlot changed: update SLOT_FIELDS')
    c['GATEWAY_SLOTS'] = number(gw, r'GatewaySlot gateway_slots\[(\d+)\];', 'gateway.unsafe.mln')
    thread = show(repos, KER, 'src/kernel/thread.unsafe.mln')
    c['kernel_signal'] = enum_values(thread, 'KernelSignal', 'thread.unsafe.mln')
    comp = show(repos, OS_, 'src/ui/compositor.unsafe.mln')
    wake = re.search(r'i32 WAKE_BITS = ([^;]+);', comp)
    if not wake:
        raise SystemExit('compositor.unsafe.mln: no WAKE_BITS')
    c['wake_bits'] = [x.strip().split('::')[1] for x in wake.group(1).split('|')]
    c['wake_mask'] = sum(c['kernel_signal'][x] for x in c['wake_bits'])
    return c


# ---- the machine ----

def symbol_lines(image):
    out = {}
    for line in image.with_name(image.name + '.map').read_text(encoding='utf-8').splitlines():
        if line.startswith('0x'):
            address, _, symbol = line.partition(' ')
            out[symbol] = int(address, 16)
    return out


def one(symbols, name, module):
    hits = [a for s, a in symbols.items() if s == name or s.startswith(f'{name}{trace.PRIVATE_MARK}{module}:')]
    if len(hits) != 1:
        raise SystemExit(f'map: {name} of {module} is at {len(hits)} places')
    return hits[0]


def size_of(symbols, at):
    return min(a for a in symbols.values() if a > at) - at


def kernel_symbols(image):
    s = symbol_lines(image)
    out = {'g_requests': one(s, 'g_requests', 'channel'), 'g_channels': one(s, 'g_channels', 'ipc'), 'g_ring': one(s, 'g_ring', 'ipc'),
           'gateway_slots': one(s, 'gateway_slots', 'gateway')}
    for k in ('g_channels', 'g_ring', 'gateway_slots'):
        out[k + '_size'] = size_of(s, out[k])
    return out


def editor_symbols(image):
    """The Editor's current_owner, and the "" runtime_ui_request puts in S0 and S1: the address its LUI and ADDIS
    make, which must be runtime's first string, a NUL."""
    s = symbol_lines(image)
    out = {'current_owner': one(s, 'current_owner', 'runtime'), 'empty': one(s, 's_0', 'runtime'), 'ui_request': s['runtime_ui_request']}
    data = image.read_bytes()
    word = lambda at: int.from_bytes(data[at:at + 4], 'big')  # noqa: E731
    entry, text_offset, text_size, data_offset = word(8), word(12), word(16), word(20)
    base = entry & ~0xFFF
    made = []
    at = out['ui_request']
    for _ in range(160):
        w, nxt = word(text_offset + at - base), word(text_offset + at + 4 - base)
        if w >> 26 == 0x25 and nxt >> 26 == 0x19 and (w >> 21) & 31 == (nxt >> 21) & 31:   # LUI rN; ADDIS rN
            low = nxt & 0x1FFFFF
            made.append(((w & 0x1FFFFF) << 11) + (low - 0x200000 if low & 0x100000 else low))
        at += 4
    out['ui_request_addresses'] = made
    if not made or any(a != out['empty'] for a in made[:2]):
        raise SystemExit(f'runtime_ui_request builds {[hex(a) for a in made]}, not runtime\'s s_0 {out["empty"]:#x}')
    data_base = base + ((text_size + PAGE - 1) & ~(PAGE - 1))
    out['empty_byte'] = data[data_offset + out['empty'] - data_base]
    if out['empty_byte'] != 0:
        raise SystemExit(f'runtime\'s s_0 at {out["empty"]:#x} is not "" in editor.mbin')
    return out


def read_machine(os, ksyms, editor_space, esyms):
    """What the chapter shows from the stopped machine, all plain data."""
    def read(address, length):
        out = b''
        while length > 0:
            n = min(length, 65536)
            out += bytes.fromhex(os._request('memory.read', {'address': address, 'length': n})['hex'])
            address += n
            length -= n
        return out

    def word(address):
        return int.from_bytes(read(address, 4), 'big')

    out = {'symbols': ksyms, 'editor_symbols': esyms}
    out['g_requests'] = word(ksyms['g_requests'])
    out['g_channels'] = read(ksyms['g_channels'], ksyms['g_channels_size']).hex()
    out['gateway_slots'] = read(ksyms['gateway_slots'], ksyms['gateway_slots_size']).hex()
    out['g_ring'] = read(ksyms['g_ring'], ksyms['g_ring_size']).hex()
    # every gateway slot's staging buffers, as they are now
    slots = words_of(out['gateway_slots'])
    out['buffers'] = {}
    for i in range(GATEWAY_SLOTS):
        s = dict(zip(SLOT_FIELDS, slots[i * len(SLOT_FIELDS):(i + 1) * len(SLOT_FIELDS)]))
        if s['reply_ch']:
            out['buffers'][str(i)] = {'s0': read(s['s0'], 64).hex(), 's1': read(s['s1'], 16).hex(), 'result': read(s['result'], 64).hex()}
    # the Editor's memory, through its own page tables
    pd = editor_space & ~0xFFF

    def translate(va):
        pde = word(pd + ((va >> 22) & 0x3FF) * 4)
        if not pde & V:
            return None
        pte = word((pde & ~0xFFF) + ((va >> 12) & 0x3FF) * 4)
        if not pte & V:
            return None
        return (pte & ~0xFFF) | (va & 0xFFF)

    def user_read(va, length):
        data = b''
        while length > 0:
            pa = translate(va)
            n = min(length, PAGE - (va & 0xFFF))
            if pa is None:
                raise SystemExit(f'the Editor has no page at {va:#x}')
            data += read(pa, n)
            va += n
            length -= n
        return data

    owner = int.from_bytes(user_read(esyms['current_owner'], 4), 'big')
    # the walk to the title's page, as user_access.check and copy make it in software (mmu.user_mapping)
    va = owner + TITLE_OFFSET
    pdi, pti = (va >> 22) & 0x3FF, (va >> 12) & 0x3FF
    pde = word(pd + pdi * 4)
    pte = word((pde & ~0xFFF) + pti * 4) if pde & V else 0
    out['editor'] = {'pdbr': pd, 'current_owner': owner, 'state': user_read(owner, 112).hex(),
                     'empty': user_read(esyms['empty'], 4).hex(),
                     'walk': {'va': va, 'pdi': pdi, 'pde': pde, 'pti': pti, 'pte': pte, 'pa': (pte & ~0xFFF) | (va & 0xFFF)}}
    return out


def words_of(hexstr):
    return [int(hexstr[i:i + 8], 16) for i in range(0, len(hexstr), 8)]


def drive(run, programs, args):
    """Types x into the Editor with every call traced, as record_films.drive does, then reads the stopped machine.
    Leaves trace.json, meta.json and machine.json in run."""
    sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
    from mydomtester import MyOS, MyOSError, expect  # noqa: E402
    ksyms = kernel_symbols(run / 'kernel_linked.mbin')
    esyms = editor_symbols(run / 'user' / 'editor.mbin')
    trace.thread_variable(run)
    flags = [*session.emulator_arguments(run, run / 'profile.json'), '--timer-interval', str(trace.TIMER_INTERVAL_US)]
    started = time.monotonic()
    with MyOS.launch(run / 'firmware_linked.mbin', disk=run / 'disk.img', myemu_path=args.myemu, extra_args=flags) as os:
        try:
            os._request('memory.read', {'address': ksyms['g_requests'], 'length': 4})
        except MyOSError as error:
            raise SystemExit(f'{args.myemu} cannot read memory ({error}); rebuild runtime/MyEmulator') from error
        expect(os.get_by_role('window', name='Editor')).to_be_visible()
        expect(os.get_by_role('window', name='Terminal')).to_be_visible()
        os.raise_window('Editor')
        os.get_by_test_id('editor-text').click()
        before = os.snapshot()
        settled = time.monotonic() + 2
        while time.monotonic() < settled:
            after = os.snapshot()
            if after.revision == before.revision:
                break
            before = after
        window = trace.node(before, role='window', name='Editor')
        os._request('trace.start', {'all': True, 'interrupts': True, 'limit': 3_000_000})
        os._request('input.key.type', {'text': 'x'})
        follower = trace.Follower(os, programs)
        follower.read()
        deadline = time.monotonic() + 60
        while not follower.settled() and time.monotonic() < deadline:
            os._request('screen.next_frame', {}, timeout=30)
            follower.read()
        if not follower.settled():
            print('warning: the Editor had not gone idle, or the screen had not shown its last request', file=sys.stderr)
        os._request('trace.stop', {})
        os._request('trace.write', {'path': str(run / 'trace.json')}, timeout=120)
        raw = json.loads((run / 'trace.json').read_text(encoding='utf-8'))
        space = next((s['space'] for s in raw['spaces'] if trace.identify(s, programs) == 'editor'), None)
        if space is None:
            raise SystemExit('the trace names no address space for the Editor')
        # From here on only memory.read: the guest stands still, so all of it is one moment.
        machine = read_machine(os, ksyms, space, esyms)
        shown = os.snapshot()
        title = {'before': window.text, 'after': trace.node(shown, role='window', name='Editor').text}
        if not title['after'].startswith('*'):
            raise SystemExit(f'the Editor never marked its title: {title}')
        nodes = [{'id': n.id, 'parent': n.parent, 'role': n.role, 'name': n.name, 'text': n.text, 'test_id': n.test_id,
                  'bounds': [n.bounds.x, n.bounds.y, n.bounds.width, n.bounds.height]}
                 for n in shown.nodes if n.id == window.id or n.parent == window.id]
        ran = time.monotonic() - started
    meta = {'typed': 'x', 'title': title, 'window': {'id': window.id, 'box': [window.bounds.x, window.bounds.y, window.bounds.width, window.bounds.height]},
            'nodes': nodes, 'seconds': round(ran), 'date': datetime.datetime.now().astimezone().isoformat(timespec='seconds')}
    (run / 'meta.json').write_text(json.dumps(meta), encoding='utf-8')
    (run / 'machine.json').write_text(json.dumps(machine), encoding='utf-8')
    return machine, meta


# ---- reading the run ----

def channel(machine, c, ch):
    w = words_of(machine['g_channels'])[(ch - 1) * CHANNEL_WORDS:ch * CHANNEL_WORDS]
    ring = words_of(machine['g_ring'])
    base = (ch - 1) * c['SLOTS'] * c['MSG_WORDS']
    slots = [ring[base + k * c['MSG_WORDS']:base + (k + 1) * c['MSG_WORDS']] for k in range(c['SLOTS'])]
    return {'id': ch, 'used': w[0], 'head': w[1], 'tail': w[2], 'slots': slots}


def gateway(machine):
    w = words_of(machine['gateway_slots'])
    n = len(SLOT_FIELDS)
    return [dict(zip(SLOT_FIELDS, w[i * n:(i + 1) * n])) for i in range(len(w) // n)]


def same_event(mine, films):
    """Whether this run made films.json's request: the same calls, in the same order, at the same distances from the
    REQUEST inside each part that does not wait for a timer. The first tick falls where the trace began, so the
    request itself can start some instructions earlier or later than films.json's."""
    differ = []
    if mine['stack'] != films['stack']:
        differ.append('stack')
    if [c[:2] for c in mine['app']] != [c[:2] for c in films['app']]:
        differ.append('app calls')
    for x, y in zip(mine['interrupts'], films['interrupts']):
        if x.get('service') != y.get('service') or x.get('syscall') != y.get('syscall') or x['cause'] != y['cause']:
            differ.append(f'interrupt {y.get("service") or y["cause"]}')
        elif x.get('service') in ('REQUEST', 'REPLY') or x.get('syscall') == 'WAIT_NOTIFICATION':
            if [c for c in x['calls']] != [c for c in y['calls']]:
                differ.append(f'{y.get("service") or y.get("syscall")} at {y["at"]}: calls')
    s0, s1 = mine['served'][0][2], films['served'][0][2]
    if [[c[0], c[1], c[2] - s0, c[3] - s0] for c in mine['served']] != [[c[0], c[1], c[2] - s1, c[3] - s1] for c in films['served']]:
        differ.append('served')
    return differ


def analyse(machine, meta, raw, programs, c, films, strict=True):
    import record_films  # noqa: E402  the whole map's reader of the same kind of run
    rec, events = record_films.record(raw, {'typed': 'x', 'title': meta['title'], 'window': meta['window']}, programs)
    mine, req = rec['request'], films['request']
    differ = same_event(mine, req)
    if differ and strict:
        raise SystemExit(f'this run\'s request is not films.json\'s ({", ".join(differ)}): run again')
    if meta['title'] != films['title_text'] or meta['window']['id'] != films['window']['id']:
        raise SystemExit(f'this run\'s title {meta["title"]} or window {meta["window"]} is not films.json\'s')
    # the requests every process sent after this one: what came into the rings after it
    later = [ev for ev in events if ev['k'] == 'irq' and ev.get('service') == 'REQUEST' and ev['i'] > mine['at']]
    later_editor = [ev for ev in later if ev['t'] == mine['thread']]
    rq = channel(machine, c, machine['g_requests'])
    slot = (rq['tail'] - 1 - len(later)) % c['SLOTS']
    env = rq['slots'][slot]
    W = {name: i for i, name in enumerate(c['request_words'])}
    title = meta['title']['after']
    if env[W['OP']] != c['ui_op']['SET_TEXT'] or env[W['A0']] != meta['window']['id'] or env[W['S0_LEN']] != len(title):
        raise SystemExit(f'slot {slot} of the request ring holds {env}, not the title\'s SET_TEXT')
    pid = env[W['OWNER']]
    reply_ch = env[W['REPLY_CHANNEL']]
    gw = gateway(machine)
    mine_slot = next((i for i, s in enumerate(gw) if s['reply_ch'] == reply_ch), None)
    if mine_slot is None or mine_slot != (pid & 31) - 1:
        raise SystemExit(f'no gateway slot of pid {pid} replies on channel {reply_ch}')
    g = gw[mine_slot]
    if env[W['S0']] != g['s0'] or env[W['S1']] != g['s1']:
        raise SystemExit('the envelope\'s S0 and S1 are not the gateway slot\'s staging buffers')
    rp = channel(machine, c, reply_ch)
    reply_slot = (rp['tail'] - 1 - len(later_editor)) % c['SLOTS']
    # the Editor's form as the SDK filled it: its owner, the title in its state, the ""
    ed = machine['editor']
    state = bytes.fromhex(ed['state'])
    text = state[TITLE_OFFSET:TITLE_OFFSET + 48]
    length = int.from_bytes(state[TITLE_OFFSET + 48:TITLE_OFFSET + 52], 'big')
    if text[:length].decode('ascii') != title or length != len(title):
        raise SystemExit(f'the Editor\'s state at +{TITLE_OFFSET} holds {text[:length]!r} ({length}), not {title!r}')
    esyms = machine['editor_symbols']
    form = {k: 0 for k in c['request_fields']}
    form.update({'domain': c['domain']['UI'], 'op': c['ui_op']['SET_TEXT'], 'owner': ed['current_owner'], 'a0': meta['window']['id'],
                 's0': ed['current_owner'] + TITLE_OFFSET, 's1': esyms['empty'], 's0_len': length})
    buffers = machine['buffers'][str(mine_slot)]
    s0_now = bytes.fromhex(buffers['s0']).split(b'\0')[0].decode('ascii', 'replace')
    return {
        'request': req,
        'replay': {'at': mine['at'], 'shift': mine['at'] - req['at'], 'date': meta['date'], 'seconds': meta['seconds']},
        'pid': pid, 'thread': mine['thread'],
        'form': [form[k] for k in c['request_fields']],
        'form_ui_request': {'s0': esyms['empty'], 's1': esyms['empty']},
        'envelope': env, 'ring': {'id': rq['id'], 'head': rq['head'], 'tail': rq['tail'], 'slot': slot,
                                  'around': {str(k % c['SLOTS']): rq['slots'][k % c['SLOTS']] for k in range(slot - 1, slot + 2)},
                                  'later': len(later)},
        'reply': {'id': reply_ch, 'head': rp['head'], 'tail': rp['tail'], 'slot': reply_slot, 'words': rp['slots'][reply_slot],
                  'later': len(later_editor)},
        'gateway': {'slot': mine_slot, **g, 's0_now': s0_now},
        'editor': {'pdbr': ed['pdbr'], 'current_owner': ed['current_owner'], 'title_at': ed['current_owner'] + TITLE_OFFSET,
                   'title_bytes': text[:length + 1].hex(), 'empty_at': esyms['empty'], 'walk': ed['walk'],
                   'state_words': [int.from_bytes(state[i:i + 4], 'big') for i in range(0, 112, 4)]},
        'nodes': meta['nodes'],
    }


def ring_lines(seen, c):
    """What --ring prints: the request ring around the title's request, the Editor's reply, its staging buffer."""
    names = {v: k for k, v in c['ui_op'].items()}
    W = {name: i for i, name in enumerate(c['request_words'])}
    r, p, g = seen['ring'], seen['reply'], seen['gateway']
    out = [f'request channel {r["id"]}: head {r["head"]}, tail {r["tail"]} ({c["SLOTS"]} slots of {c["MSG_WORDS"]} words)']
    for k, env in sorted(r['around'].items(), key=lambda kv: (int(kv[0]) - r['slot'] + 1) % c['SLOTS']):
        out.append(f'  slot {int(k):2}: {names.get(env[W["OP"]], env[W["OP"]])} owner {env[W["OWNER"]]} a0 {env[W["A0"]]} '
                   f's0 {env[W["S0"]]:#010x} s0_len {env[W["S0_LEN"]]} reply {env[W["REPLY_CHANNEL"]]}')
    out.append(f'reply channel {p["id"]}: head {p["head"]}, tail {p["tail"]}')
    out.append(f'  slot {p["slot"]:2}: ' + ' '.join(str(x) for x in p['words']))
    out.append(f'gateway slot {g["slot"]}: s0 {g["s0"]:#010x} holds "{g["s0_now"]}", pending {g["pending"]}')
    return out


def ask_runs(build):
    """ask.py as the chapter's third exercise runs it: as it is, then with S0 at 0x50000000. What each printed."""
    sys.path.insert(0, str(HERE))
    import ask  # noqa: E402
    runs, source = [], None
    for s0, cmd in (('"hello"', ''), ('(char*)0x50000000', ' --s0 0x50000000')):
        seen = ask.run(10, s0, build)
        source = source or (ask.WORK / 'ask.unsafe.mln').read_text(encoding='utf-8')   # the program as it is
        runs.append({'command': f'python3 docs/atlas/pages/learn-requests/ask.py{cmd}', 'lines': ask.report(seen), 'seen': seen})
        print(f'ask{cmd}: {seen["terminal"][1:-1]}, title {seen["title_after"]!r}')
    return {'runs': runs, 'source': source}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--build', type=Path, default=ROOT / 'build')
    ap.add_argument('--myemu', type=Path, default=MYEMU)
    ap.add_argument('--keep', type=Path, help='keep the raw run (trace.json, meta.json, machine.json) here')
    ap.add_argument('--raw', type=Path, help='only re-read a run kept with --keep')
    ap.add_argument('--ring', action='store_true', help='run once and print the rings the request went by')
    args = ap.parse_args()
    repos = pins()
    c = facts(repos)
    films = json.loads((WHOLE / 'data' / 'films.json').read_text(encoding='utf-8'))
    SANDBOX.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='run-', dir=SANDBOX) as tmp:
        if args.raw:
            run = args.raw
            programs = trace.load_programs(args.build)
        else:
            run = trace.copy_build(args.build, Path(tmp))
            programs = trace.load_programs(run)
            drive(run, programs, args)
            if args.keep:
                args.keep.mkdir(parents=True, exist_ok=True)
                for name in ('trace.json', 'meta.json', 'machine.json'):
                    shutil.copyfile(run / name, args.keep / name)
        machine = json.loads((run / 'machine.json').read_text(encoding='utf-8'))
        meta = json.loads((run / 'meta.json').read_text(encoding='utf-8'))
        raw = json.loads((run / 'trace.json').read_text(encoding='utf-8'))
        seen = analyse(machine, meta, raw, programs, c, films, strict=not args.ring)
        if args.ring:
            print('\n'.join(ring_lines(seen, c)))
            return
        exercise = run / 'exercise.json'
        if args.raw and exercise.exists():
            asked = json.loads(exercise.read_text(encoding='utf-8'))
        else:
            asked = ask_runs(args.build)
            exercise.write_text(json.dumps(asked), encoding='utf-8')
            if args.keep:
                shutil.copyfile(exercise, args.keep / 'exercise.json')
    out = {
        'title': '要求と返事：読むコードと、追う 1 通',
        'sources': sources(repos, '', KER, OS_, SDK, STD, EMU),
        'code': cut(EXCERPTS, repos),
        'facts': c,
        'films': {k: films[k] for k in ('date', 'sources', 'typed', 'title_text', 'window', 'end', 'bands', 'irqs', 'swaps', 'threads', 'seats', 'timer_interval_us')},
        **seen,
        'ring_lines': ring_lines(seen, c),
        'ask': asked,
    }
    OUT.mkdir(exist_ok=True)
    for name in ('title-before.png', 'title-after.png'):
        shutil.copyfile(WHOLE / 'data' / name, OUT / name)
    (OUT / 'chapter.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f"wrote {OUT / 'chapter.json'} ({(OUT / 'chapter.json').stat().st_size:,} bytes): {len(out['code'])} excerpts; "
          f"request ring {seen['ring']['id']} slot {seen['ring']['slot']}, reply ring {seen['reply']['id']} slot {seen['reply']['slot']}, "
          f"pid {seen['pid']}, this run's request {seen['replay']['shift']:+,} instructions from films.json's")


if __name__ == '__main__':
    main()
