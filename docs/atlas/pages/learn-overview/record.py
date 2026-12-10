"""Records what the chapter 「全体像」 shows: the code it reads and the one key it follows through every layer.

The code is cut from the commits the root pins (git show, not the working tree) by what the lines say, with
_course/excerpts.py, so the excerpts follow the code when it moves; a marker that no longer matches stops the
recorder. The numbers the figures draw from the code (addresses, sizes, enum values) are read the same way.

The run is the one every chapter follows, x typed into the Editor (docs/atlas/pages/whole/data/films.json, from
whole/record_films.py): who had the CPU when, every interrupt, the title request and the timer that gave the CPU
back. This chapter also needs what that recording does not keep, so `--run` types the same key again with the same
driver, the profile reset around it, and keeps in run.json (beside this file):

- whose code ran each instruction: the profile's count for every address, each address put under the repository of
  the function it is in (MyKernel, MyOS, its apps, MyAppFramework, MyStdLib), split by address space;
- the functions the key went through, each with the instructions where it was entered and left (from the trace,
  which logs every call), and for each frame painted how many instructions the paint took, outside interrupts, how
  many damaged rectangles it walked and how many 2D commands it gave the device;
- the DOM before and after, the screen's pixels each frame changed, and the Editor's window and the taskbar as each
  frame showed them (data/window-*.png, data/taskbar-*.png, halved to the UI's own pixels);
- what the three images the machine runs are made of: their bytes of code by repository.

The run is deterministic: --run checks that it took exactly as many instructions as films.json, with the same
switches of thread, and stops if not.

    python3 docs/atlas/pages/learn-overview/record.py               # from run.json and the recordings above
    python3 docs/atlas/pages/learn-overview/record.py --run DIR     # first type x again (about 15 s); the raw run stays in DIR
"""
from __future__ import annotations

import argparse
import datetime
import json
import re
import shutil
import sys
import time
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / 'data'
RUN = HERE / 'run.json'
WHOLE = HERE.parent / 'whole' / 'data'
sys.path.insert(0, str(HERE.parent / '_course'))
from excerpts import cut, pins, show, sources  # noqa: E402

# id: (repository, file, [pieces], language); the pieces are _course/excerpts.py's.
EXCERPTS = {
    # 1: the run
    'drive': ('', 'docs/atlas/pages/whole/record_films.py', [('lines', "os.raise_window('Editor')", "os.get_by_test_id('editor-text').click()"),
                                                             ('lines', "os._request('input.key.type', {'text': TYPED})", "os._request('input.key.type', {'text': TYPED})")], 'py'),
    # 2: the layers
    'emu.map': ('runtime/MyEmulator', 'src/constants.rs', [('lines', 'pub const RAM_START', 'pub const VRAM_BASE'), ('lines', 'pub const IO_BASE', 'pub const IO_END_INCLUSIVE')], 'rust'),
    'fw.load': ('system/MyFirmware', 'src/fw/main.unsafe.mln', [('lines', '// The kernel image goes here', 'i32 KERNEL_BLOCK = 16000;')], 'mln'),
    'os.boot': ('system/MyOS', 'src/boot/main.unsafe.mln', [('lines', 'Result<i32, SchedulerError> shell_task', 'app.launch_named("Terminal");'), ('lines', 'compositor.run();', 'compositor.run();')], 'mln'),
    'sdk.run': ('system/MyAppFramework', 'src/app.unsafe.mln', [('fn', 'export i32 run<T: App>()')], 'mln'),
    'build.tools': ('', 'qa/runners/build_toolchain.py', [('lines', 'MLC = MYLANGCOMPILER_DIR', 'MLLINKER = MYLINKER_DIR')], 'py'),
    'build.kernel': ('', 'qa/runners/run_system.py', [('lines', '# 3. Build Kernel', 'description="build kernel image",'), ('lines', 'mkfs_cmd = [sys.executable', 'mkfs_cmd = [sys.executable', 1)], 'py'),
    # 3: the key becomes an interrupt
    'emu.key': ('runtime/MyEmulator', 'src/control_stdio.rs', [('lines', 'fn key_type(machine: &mut Machine', 'for ch in text.chars()')], 'rust'),
    'emu.push': ('runtime/MyEmulator', 'src/machine/interrupts.rs', [('fn', 'pub fn push_key_event(&mut self, kind: u32, code: u32, mods: u32)')], 'rust'),
    'k.dispatch': ('system/MyKernel', 'src/kernel/irq_dispatch.unsafe.mln', [
        ('lines', 'export void dispatch(i32 sp) {', 'mem.write_word(IRQ_CAUSE_ADDR, cause);'),
        ('lines', 'if (cause & IRQ_CAUSE_KEYBOARD) {', 'thread.notify_all(KernelSignal::INPUT);', 1),
        ('lines', 'if (cause & IRQ_CAUSE_TIMER) {', 'irq_resume(sp);')], 'mln'),
    'k.drain': ('system/MyKernel', 'src/io/keyboard.unsafe.mln', [('fn', 'export void drain_hw()'), ('fn', 'export void inject(i32 type, i32 code, i32 mods)')], 'mln'),
    # 4: the OS writes x into the DOM
    'os.keys': ('system/MyOS', 'src/ui/compositor.unsafe.mln', [('lines', '// Keyboard events go to whichever node holds focus.', 'dom_widgets.dispatch_key_event(t, c, m);', 1)], 'mln'),
    'os.insert': ('system/MyOS', 'src/ui/dom/dom_text_edit.mln', [('fn', 'export void input_insert(borrow NodeRow n, i32 c)')], 'mln'),
    'os.edited': ('system/MyOS', 'src/ui/dom/dom_widgets.mln', [('fn', 'void edited(borrow NodeRow n, EditResult r)')], 'mln'),
    'os.push': ('system/MyOS', 'src/ipc/events.unsafe.mln', [('fn', 'export void push(Pid owner, i32 id, i32 kind, i32 arg, i32 token, str text)')], 'mln'),
    'os.pass': ('system/MyOS', 'src/ui/compositor.unsafe.mln', [('lines', 'if (served) { g_paint_deferred++; }', 'present_frame();', 3)], 'mln'),
    # 5: the Editor hears that the text changed
    'sdk.next': ('system/MyAppFramework', 'src/runtime/runtime.unsafe.mln', [('fn', 'export Step next()')], 'mln'),
    'app.edited': ('system/MyOS', 'src/apps/editor.dom.mln', [('fn', 'void (borrow Editor e) retitle()'), ('fn', 'void (borrow Editor e) edited()')], 'mln'),
    'app.view': ('system/MyOS', 'src/apps/editor.dom.mln', [('lines', 'return <Window title={e.title}', 'return <Window title={e.title}'),
                                                           ('lines', '<Label text={"Ln %d, Col %d"', '<Label text={"Ln %d, Col %d"')], 'mln'),
    'sdk.title': ('system/MyAppFramework', 'src/elements.mln', [('lines', 'void send_text(NodeId id, str value) {', 'export void Label_text(i32 slot, str value) {', 2)], 'mln'),
    # 6: the request crosses into the OS
    'c.request': ('', 'contracts/myapp/message.contract.mln', [('lines', 'export struct Request {', 'i32 s1_len;', 1)], 'mln'),
    'sdk.send': ('system/MyAppFramework', 'src/runtime/runtime.unsafe.mln', [('fn', 'export Request ui_request(i32 op)'), ('fn', 'export RequestStatus send(borrow Request request)')], 'mln'),
    'sdk.request': ('system/MyAppFramework', 'src/runtime/transport.unsafe.mln', [('fn', 'export i32 request(borrow Request m)')], 'mln'),
    'std.os_call': ('toolchain/MyStdLib', 'platform/myos/syscall.masm', [('lines', '; SyscallStatus os_call(i32 service, i32 args, i32 *value_out)', 'mov pc, lr')], 'masm'),
    'k.oscall': ('system/MyKernel', 'src/kernel/syscall.unsafe.mln', [('lines', 'if (sys_nr == Syscall::OS_CALL) {', 'Result<i32, OsServiceError> result = g_os_handler(pid, arg1, UserAddress(arg2));')], 'mln'),
    'os.gateway': ('system/MyOS', 'src/ipc/gateway.unsafe.mln', [('lines', '    Request request;', 'gateway_slots[i].pending = true;')], 'mln'),
    'os.submit': ('system/MyOS', 'src/ipc/channel.unsafe.mln', [('fn', 'export bool submit(Request *request, ChannelId reply_channel)')], 'mln'),
    # 7: the OS carries it out and answers
    'os.serve': ('system/MyOS', 'src/ipc/channel.unsafe.mln', [('fn', 'export bool serve()')], 'mln'),
    'os.set_text': ('system/MyOS', 'src/ui/dom/dom.mln', [('fn', 'export void set_text(NodeId id, str text)')], 'mln'),
    'os.reply': ('system/MyOS', 'src/ipc/gateway.unsafe.mln', [('lines', 'if (!ipc.recv(gateway_slots[i].reply_ch, &r[0])) {', 'scheduler.notify_pid(pid, TransportSignal::REQUEST_SPACE);')], 'mln'),
    'app.moved': ('system/MyOS', 'src/apps/editor.dom.mln', [('fn', 'void (borrow Editor e) moved(i32 line, i32 column)')], 'mln'),
    # 8: painting and the swap
    'os.render': ('system/MyOS', 'src/ui/dom/dom_render.mln', [('fn', 'export void render_scene()')], 'mln'),
    'os.fill': ('system/MyOS', 'src/ui/graphics.unsafe.mln', [('fn', 'void dma_run(i32 cmd)'), ('fn', 'export void fill_rect(i32 x, i32 y, i32 w, i32 h, i32 color)')], 'mln'),
    'os.damage': ('system/MyOS', 'src/ui/dom/dom.mln', [('lines', 'while (i < g_damage_count) {', 'damage_union_into(&g_damage[i], rect);', 3),
                                                        ('fn', 'DamageRect extent_at(borrow NodeRow n, i32 x, i32 y)')], 'mln'),
    'os.present': ('system/MyOS', 'src/ui/graphics.unsafe.mln', [('fn', 'export void present()')], 'mln'),
    'emu.swap': ('runtime/MyEmulator', 'src/machine/memory_bus.rs', [('lines', 'DISPLAY_SWAP_ADDR => {', 'self.trace_swap();', 2)], 'rust'),
    'emu.front': ('runtime/MyEmulator', 'src/machine/display.rs', [('fn', 'pub fn swap(&mut self)')], 'rust'),
}

# Where the key's steps are, in instructions: docs/atlas/traces/ui-request.json, MyProfiler's trace of the same key
# (make atlas-trace), which logs the calls of these functions. record.py checks that it is films.json's run.
TRACE = ROOT / 'docs' / 'atlas' / 'traces' / 'ui-request.json'
PICTURE_MARGIN = 16    # screen pixels kept around the window, for its shadow (as MyProfiler's trace keeps)


def layer_of(path):
    """Whose code a source file is: the repository, and MyOS's apps apart from MyOS. Assembly has no line table."""
    for prefix, layer in (('system/MyOS/src/apps/', 'app'), ('system/MyOS/', 'os'), ('system/MyKernel/', 'kernel'),
                          ('system/MyAppFramework/', 'sdk'), ('toolchain/MyStdLib/', 'std'), ('contracts/', 'contracts'),
                          ('system/MyFirmware/', 'firmware')):
        if path.startswith(prefix):
            return layer
    return 'asm' if not path else 'other'


# ---- facts read from the code at the pinned commits ----
def facts(repos):
    def text(repo, path):
        return show(repos, repo, path)

    def num(pattern, source, where):
        m = re.search(pattern, source, re.M)
        if not m:
            sys.exit(f'{where}: no line matches {pattern!r} (the code moved; update record.py)')
        return int(m.group(1).replace('_', ''), 0)

    def enum(source, name, where):
        """export enum Name { A = 1, B, ... } as {member: value}."""
        body = re.search(r'enum\s+' + name + r'\s*\{(.*?)\}', re.sub(r'//[^\n]*', '', source), re.S)
        if not body:
            sys.exit(f'{where}: no enum {name}')
        out, value = {}, 0
        for entry in body.group(1).split(','):
            entry = entry.strip()
            if not entry:
                continue
            key, _, explicit = entry.partition('=')
            if explicit.strip():
                value = int(explicit.strip(), 0)
            out[re.sub(r'\(.*', '', key.strip())] = value
            value += 1
        return out

    emu = text('runtime/MyEmulator', 'src/constants.rs')
    io = num(r'pub const IO_BASE: u32 = (0x[\da-fA-F_]+);', emu, 'constants.rs')
    at = lambda name: io + num(r'pub const ' + name + r': u32 = IO_BASE \+ (0x[\da-fA-F]+);', emu, 'constants.rs')  # noqa: E731
    conf = text('runtime/MyEmulator', 'config/hardware.conf')
    fw = text('system/MyFirmware', 'src/fw/main.unsafe.mln')
    kbd = text('system/MyKernel', 'src/io/keyboard.unsafe.mln')
    ipc = text('system/MyKernel', 'src/kernel/ipc.unsafe.mln')
    message = text('', 'contracts/myapp/message.contract.mln')
    request_fields = re.findall(r'^\s+(?:RequestDomain|i32|char \*)\s*(\w+);', re.search(r'export struct Request \{(.*?)\};', message, re.S).group(1), re.M)
    syscall_masm = text('toolchain/MyStdLib', 'platform/myos/syscall.masm')
    theme = text('system/MyOS', 'src/ui/theme.mln')
    dom = text('system/MyOS', 'src/ui/dom/dom.mln')
    return {
        'ram': num(r'pub const RAM_SIZE: u32 = (0x[\da-fA-F_]+);', emu, 'constants.rs'),
        'vram': num(r'pub const VRAM_BASE: u32 = (0x[\da-fA-F_]+);', emu, 'constants.rs'),
        'io': io,
        'ssd_block': num(r'pub const SSD_BLOCK_SIZE: usize = (\d+);', emu, 'constants.rs'),
        'ssd_blocks': num(r'pub const SSD_BLOCK_COUNT: usize = (\d+);', emu, 'constants.rs'),
        'display_w': num(r'^display_width=(\d+)', conf, 'hardware.conf'),
        'display_h': num(r'^display_height=(\d+)', conf, 'hardware.conf'),
        'kbd_depth': num(r'pub const KBD_EVENT_QUEUE_DEPTH: usize = (\d+);', emu, 'constants.rs'),
        'kbd_char': num(r'pub const KBD_EVT_CHAR: u32 = (\d+);', emu, 'constants.rs'),
        'kbd_regs': {name: at(f'KBD_EVT_{name}_ADDR') for name in ('STATUS', 'TYPE', 'CODE', 'MODS', 'POP')},
        'irq_cause': at('IRQ_CAUSE_ADDR'),
        'cause_keyboard': 1 << num(r'pub const IRQ_CAUSE_KEYBOARD: u32 = 1 << (\d+);', emu, 'constants.rs'),
        'swap_addr': at('DISPLAY_SWAP_ADDR'),
        'dma_cmd_addr': at('DMA2D_CMD_ADDR'),
        'kernel_base': num(r'i32 KERNEL_BASE = (0x[\da-fA-F]+);', fw, 'MyFirmware main'),
        'kernel_block': num(r'i32 KERNEL_BLOCK = (\d+);', fw, 'MyFirmware main'),
        'key_queue': num(r'i32 QUEUE_SIZE = (\d+);', kbd, 'keyboard.unsafe.mln'),
        'signal': enum(text('system/MyKernel', 'src/kernel/thread.unsafe.mln'), 'KernelSignal', 'thread.unsafe.mln'),
        'msg_words': num(r'export const i32 MSG_WORDS = (\d+);', ipc, 'ipc.unsafe.mln'),
        'slots': num(r'^i32 SLOTS = (\d+);', ipc, 'ipc.unsafe.mln'),
        'event_kind': enum(message, 'EventKind', 'message.contract.mln'),
        'domain': enum(message, 'RequestDomain', 'message.contract.mln'),
        'transport': enum(message, 'TransportSignal', 'message.contract.mln'),
        'request_fields': request_fields,
        'ui_op': enum(text('', 'contracts/myapp/ui.contract.mln'), 'UiOp', 'ui.contract.mln'),
        'syscall': enum(text('', 'contracts/myos/syscall.contract.mln'), 'Syscall', 'syscall.contract.mln'),
        'service': enum(text('', 'contracts/myos/services.contract.mln'), 'OsService', 'services.contract.mln'),
        'os_call_r1': num(r'^os_call:\s*\n\s*movi r1, (\d+)', syscall_masm, 'syscall.masm'),
        # what a window's damage takes beyond its box: its shadow, at the UI's scale (the display over the base size)
        'shadow_size': num(r'export const i32 SHADOW_SIZE = (\d+);', theme, 'theme.mln'),
        'shadow_offset': num(r'export const i32 SHADOW_OFFSET = (\d+);', theme, 'theme.mln'),
        'base_w': num(r'export const i32 BASE_DISPLAY_WIDTH = (\d+);', dom, 'dom.mln'),
        'base_h': num(r'export const i32 BASE_DISPLAY_HEIGHT = (\d+);', dom, 'dom.mln'),
    }


# ---- the run: type x once more and keep what the chapter needs ----
def take_run(raw):
    """Types x into the Editor as whole/record_films.py does, with the profile reset just before the key and written
    just after the trace stops (the guest runs only while a control request is served, so both cover the same
    instructions). Leaves trace.json, profile.json, frames/, dom-before.json and dom-after.json in raw."""
    sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
    sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
    from myprofiler import pictures, session, trace
    from mydomtester import MyOS, expect
    if raw.exists():
        shutil.rmtree(raw)
    raw.mkdir(parents=True)
    trace.copy_build(ROOT / 'build', raw)
    programs = trace.load_programs(raw)
    trace.thread_variable(raw)
    flags = [*session.emulator_arguments(raw, raw / 'profile-boot.json'), '--timer-interval', str(trace.TIMER_INTERVAL_US)]
    with MyOS.launch(raw / 'firmware_linked.mbin', disk=raw / 'disk.img', myemu_path=ROOT / 'runtime/MyEmulator/target/release/myemu', extra_args=flags) as os:
        expect(os.get_by_role('window', name='Editor')).to_be_visible()
        expect(os.get_by_role('window', name='Terminal')).to_be_visible()
        os.raise_window('Editor')
        os.get_by_test_id('editor-text').click()
        before = os.snapshot()
        settled = time.monotonic() + 2
        while time.monotonic() < settled:   # let the click's events play out
            after = os.snapshot()
            if after.revision == before.revision:
                break
            before = after
        (raw / 'dom-before.json').write_text(json.dumps(os._request('dom.snapshot', {})), encoding='utf-8')
        frames = raw / 'frames'
        frames.mkdir()
        os._request('screen.screenshot', {'path': str(frames / 'before.png')})
        screen = pictures.read(frames / 'before.png')
        os._request('profile.reset', {})
        os._request('trace.start', {'all': True, 'interrupts': True, 'limit': 3_000_000,
                                    'frames': {'x': 0, 'y': 0, 'width': screen.width, 'height': screen.height}})
        os._request('input.key.type', {'text': 'x'})
        follower = trace.Follower(os, programs)
        follower.read()
        deadline = time.monotonic() + 60
        while not follower.settled() and time.monotonic() < deadline:
            os._request('screen.next_frame', {}, timeout=30)
            follower.read()
        if not follower.settled():
            sys.exit('the Editor had not gone idle, or the screen had not shown its last request')
        os._request('trace.stop', {})
        os._request('profile.write', {'path': str(raw / 'profile.json')})
        os._request('trace.write', {'path': str(raw / 'trace.json'), 'frames': str(frames)}, timeout=120)
        (raw / 'dom-after.json').write_text(json.dumps(os._request('dom.snapshot', {})), encoding='utf-8')


def asm_homes(repos):
    """{label: layer} for every label an assembly file of the system defines, at the pinned commits; 'asm' for a label
    more than one repository defines (each image's __START__ comes from its own stub)."""
    import subprocess
    homes = {}
    for repo, layer in (('system/MyKernel', 'kernel'), ('system/MyOS', 'os'), ('toolchain/MyStdLib', 'std'), ('system/MyFirmware', 'firmware'),
                        ('system/MyAppFramework', 'sdk')):
        found = subprocess.run(['git', '-C', str(ROOT / repo), 'grep', '-h', '-E', r'^[A-Za-z_][A-Za-z0-9_]*:', repos[repo][0], '--', '*.masm'],
                               capture_output=True, text=True).stdout
        for line in found.splitlines():
            label = line.split(':', 1)[0]
            homes[label] = layer if homes.get(label, layer) == layer else 'asm'
    return homes


class NotTheRun(Exception):
    """The run went otherwise than films.json's. Where a timer tick lands is not part of that: the timer runs on the
    host's clock, so a tick that cuts a long paint in two can come a few hundred instructions earlier or later from one
    run to the next, and what runs between moves with it. The work itself, and so every count here, is the same."""


def summarize(raw, films, repos):
    sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
    from myprofiler import pictures, trace
    programs = trace.load_programs(raw)
    t = json.loads((raw / 'trace.json').read_text(encoding='utf-8'))
    p = json.loads((raw / 'profile.json').read_text(encoding='utf-8'))
    spaces = {s['space']: trace.identify(s, programs) for s in t['spaces']}
    spaces[0] = 'kernel'
    start, events = t['started']['retired'], t['events']
    end = events[-1]['retired'] - start
    kernel = programs['kernel']

    def fn(e):
        prog = kernel if e['space'] == 0 else programs.get(spaces.get(e['space'], ''))
        f = prog.function_at(e['pc']) if prog else None
        return f.name if f else f"{e['pc']:#010x}"

    # the same run as films.json: as many instructions and events, the same frames at the same instructions, the same
    # threads in the same order (where a tick lands may differ: see NotTheRun)
    order = [e['thread'] for e in events if e['kind'] == 'switch']
    swaps = [[e['retired'] - start, e.get('frame')] for e in events if e['kind'] == 'swap']
    want = [b[2] for b in films['bands'][1:]]
    if end != films['end'] or len(events) != films['events'] or swaps != films['swaps'] or order != want:
        raise NotTheRun(f'{end:,} instructions, {len(events):,} events, frames {swaps}, threads {order}; films.json: '
                        f'{films["end"]:,}, {films["events"]:,}, {films["swaps"]}, {want}')

    # whose code ran: the profile counts every instruction at its address. It goes on to count the instruction the CPU
    # was entering when the trace's last event came, so that one is taken off where it was counted: the trace ends
    # as the idle loop calls wfi_cpu, and the profile has that call's wfi.
    extra = p['total_instructions'] - end
    last = events[-1]
    if extra and not (extra == 1 and last['kind'] == 'enter' and fn(last) == 'wfi_cpu'):
        sys.exit(f'the profile counted {extra} instructions past the trace, after {last["kind"]} {fn(last)}')
    asm = asm_homes(repos)
    layers, by_space, hot = Counter(), Counter(), Counter()
    for h in p['pc_hits']:
        name = spaces.get(h['space'], '')
        prog = kernel if h['space'] == 0 else programs.get(name)
        f = prog.function_at(h['pc']) if prog else None
        hits = h['hits'] - (extra if f and f.name == 'wfi_cpu' and h['pc'] == f.pc else 0)
        layer = layer_of(f.file) if f else 'unknown'
        if layer == 'asm':   # assembly has no line table: the repository whose .masm defines the label
            layer = asm.get(f.name, 'asm')
        layers[(name, layer)] += hits
        by_space[name] += hits
        hot[(name, f.name if f else '?', layer)] += hits
    threads = {str(x['thread']): x['instructions'] for x in p['threads']}
    threads['-1'] -= extra
    if sum(layers.values()) != end or sum(threads.values()) != end:
        sys.exit(f'the profile does not add up to the trace: {sum(layers.values()):,} and {sum(threads.values()):,} against {end:,}')
    opcodes = {x['mnemonic']: x['count'] for x in p['opcode_hits']}
    opcodes['WFI'] -= extra
    io_page = lambda rows: sum(x['count'] for x in rows if x['page'] == 0x24000000)  # noqa: E731

    # each frame painted: the instructions of present_frame on the compositor's thread outside interrupts, the
    # damaged rectangles it walked (one paint_desktop each) and the 2D commands it gave (one dma_run each)
    paints, depth, inside, cur, last = [], Counter(), 0, events[0]['thread'], start
    for e in events:
        if cur == 0 and inside and depth[0] == 0:
            paints[-1]['ins'] += e['retired'] - last
        last, k = e['retired'], e['kind']
        if k == 'switch':
            cur = e['thread']
        elif k == 'irq':
            depth[e['thread']] += 1
        elif k == 'iret':
            depth[e['thread']] -= 1
        elif k in ('enter', 'exit') and e['thread'] == 0 and e['space'] == 0:
            name = fn(e)
            if name == 'compositor.present_frame':
                if k == 'enter':
                    inside = 1
                    paints.append({'at': e['retired'] - start, 'ins': 0, 'rects': 0, 'dma': 0, 'glyphs': 0})
                else:
                    inside = 0
                    paints[-1]['end'] = e['retired'] - start
            elif inside and k == 'enter':
                key = {'dom_render.paint_desktop': 'rects', 'graphics.dma_run': 'dma', 'graphics.mask_blit': 'glyphs'}.get(name)
                if key:
                    paints[-1][key] += 1
    for paint, swap in zip(paints, swaps):
        paint['swap'] = swap[0]

    # the screen: the DOM before and after, what each frame changed, the pictures
    dom0 = json.loads((raw / 'dom-before.json').read_text(encoding='utf-8'))
    dom1 = json.loads((raw / 'dom-after.json').read_text(encoding='utf-8'))
    after = {n['id']: n for n in dom1['nodes']}
    nodes = [{'id': n['id'], 'parent': n['parent'], 'role': n['role'], 'name': n['name'], 'test': n['testId'],
              'box': [n['bounds'][k] for k in ('x', 'y', 'width', 'height')], 'before': n['text'], 'after': after[n['id']]['text'] if n['id'] in after else None,
              'focused': n['focused']} for n in dom0['nodes']]
    window = next(n for n in nodes if n['role'] == 'window' and n['name'] == 'Editor')
    bar = next(n for n in nodes if n['role'] == 'toolbar')
    shots = {'before': pictures.read(raw / 'frames' / 'before.png')}
    for paint, swap in zip(paints, swaps):
        shots[str(swap[1])] = pictures.read(raw / 'frames' / f'frame-{swap[1]}.png')
    names = list(shots)
    changed = []
    for a, b in zip(names, names[1:]):
        changed.append({'frame': b, 'boxes': changed_boxes(shots[a], shots[b])})
    x, y, w, h = window['box']
    m = PICTURE_MARGIN
    part = {'window': [x - m, y - m, w + 2 * m, h + 2 * m], 'taskbar': [bar['box'][0], bar['box'][1], min(bar['box'][2], x + w + m - bar['box'][0]), bar['box'][3]]}
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob('*.png'):
        old.unlink()
    for key, shot in shots.items():
        for pname, (px, py, pw, ph) in part.items():
            pictures.write(halve(pictures, pictures.crop(shot, px, py, pw, ph)), OUT / f'{pname}-{key}.png')
        if key != 'before':   # the whole screen each frame showed, at the UI's own pixels: what the paint figure draws on
            pictures.write(halve(pictures, shot), OUT / f'screen-{key}.png')

    # what the three images the machine runs are made of
    def image(path, base_name):
        prog = trace.Program(base_name, [path])
        low, high = prog.ranges[0]
        starts = [pc for pc in prog.starts if low <= pc < high]
        code = Counter()
        for k2, pc in enumerate(starts):
            code[layer_of(prog.functions[pc].file)] += (starts[k2 + 1] if k2 + 1 < len(starts) else high) - pc
        for pc in starts:   # assembly: the repository whose .masm defines the label, when only one does
            f = prog.functions[pc]
            if not f.file and asm.get(f.name, 'asm') != 'asm':
                size = (starts[starts.index(pc) + 1] if pc != starts[-1] else high) - pc
                code['asm'] -= size
                code[asm[f.name]] += size
        code = +code
        return {'file': path.name, 'bytes': path.stat().st_size, 'text': [low, high], 'code': dict(code)}
    images = {'firmware': image(raw / 'firmware_linked.mbin', 'firmware'), 'kernel': image(raw / 'kernel_linked.mbin', 'kernel'),
              'editor': image(raw / 'user' / 'editor.mbin', 'editor')}
    build = trace.build_info(raw, programs)
    return {
        'title': 'x を Editor に 1 回打った：誰のコードが何命令走ったか、どの関数をいつ通ったか、何を描いたか',
        'date': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
        'sources': build['sources'], 'end': end, 'events': len(events), 'truncated': t.get('truncated', False),
        'threads': threads, 'spaces': dict(by_space), 'layers': [[s, l, n] for (s, l), n in sorted(layers.items(), key=lambda x: -x[1])],
        'hot': [[s, f, l, n] for (s, f, l), n in hot.most_common(12)],
        'opcodes': {k: opcodes.get(k, 0) for k in ('SYSCALL', 'IRET', 'WFI', 'CALL')},
        'io': {'reads': io_page(p['mem_reads']), 'writes': io_page(p['mem_writes'])},
        'paints': paints, 'swaps': swaps, 'changed': changed,
        'nodes': nodes, 'revision': [dom0['revision'], dom1['revision']], 'parts': part, 'images': images,
        'kernel_symbols': {name: kernel.find(name).pc for name in ('irq_dispatch.entry', 'wfi_cpu')},
        'editor_text': programs['editor'].ranges[0],
    }


def halve(pictures, picture):
    """The picture at half its size, each pixel the mean of four: the UI draws at twice its own pixels."""
    rows, w = [], picture.width // 2
    for y in range(0, picture.height - 1, 2):
        a, b, row = picture.rows[y], picture.rows[y + 1], bytearray(w * 3)
        for i in range(w * 3):
            c = (i // 3) * 6 + i % 3
            row[i] = (a[c] + a[c + 3] + b[c] + b[c + 3] + 2) >> 2
        rows.append(bytes(row))
    return pictures.Picture(w, len(rows), rows)


def changed_boxes(a, b, gap=24):
    """The pixels that differ between two frames, in boxes: pixels closer than gap share one. [x, y, w, h, pixels]."""
    boxes = []
    for y in range(a.height):
        ra, rb = a.rows[y], b.rows[y]
        if ra == rb:
            continue
        for x in range(a.width):
            if ra[x * 3:x * 3 + 3] == rb[x * 3:x * 3 + 3]:
                continue
            for bx in boxes:
                if bx[0] - gap <= x <= bx[2] + gap and bx[1] - gap <= y <= bx[3] + gap:
                    bx[0], bx[1], bx[2], bx[3], bx[4] = min(bx[0], x), min(bx[1], y), max(bx[2], x), max(bx[3], y), bx[4] + 1
                    break
            else:
                boxes.append([x, y, x, y, 1])
    merged = True
    while merged:
        merged = False
        for i in range(len(boxes)):
            for j in range(i + 1, len(boxes)):
                p, q = boxes[i], boxes[j]
                if p[0] - gap <= q[2] and q[0] - gap <= p[2] and p[1] - gap <= q[3] and q[1] - gap <= p[3]:
                    boxes[i] = [min(p[0], q[0]), min(p[1], q[1]), max(p[2], q[2]), max(p[3], q[3]), p[4] + q[4]]
                    del boxes[j]
                    merged = True
                    break
            if merged:
                break
    return [[x0, y0, x1 - x0 + 1, y1 - y0 + 1, n] for x0, y0, x1, y1, n in boxes]


def marks_of(doc, films):
    """{function: [[entered, left, thread], ...]} for every watched call in the trace, in order. Each thread keeps its
    stack; an interrupt stacks a mark on the thread it stops, its iret takes it off the thread it resumes; an exit
    that ends calls above it (unwound) ends them too. A call still open at the end ends there."""
    switches = [e['instr'] for e in doc['events'] if e['ev'] == 'switch']
    if switches != [b[0] for b in films['bands'][1:]] or doc['events'][-1]['instr'] > films['end']:
        sys.exit(f'{TRACE.name} is not films.json\'s run: switches at {switches}, against {[b[0] for b in films["bands"][1:]]}')
    marks, stacks = {}, {}
    for e in doc['events']:
        st = stacks.setdefault(e['thread'], [])
        if e['ev'] == 'enter':
            st.append([e['fn'], e['instr']])
        elif e['ev'] == 'exit' and any(x[0] == e['fn'] for x in st):
            while st:
                name, at = st.pop()
                marks.setdefault(name, []).append([at, e['instr'], e['thread']])
                if name == e['fn']:
                    break
        elif e['ev'] == 'irq':
            st.append(['⏎', e['instr']])
        elif e['ev'] == 'iret':
            while st and st.pop()[0] != '⏎':
                pass
    for th, st in stacks.items():
        for name, at in st:
            if name != '⏎':
                marks.setdefault(name, []).append([at, films['end'], th])
    for v in marks.values():
        v.sort()
    return marks


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--run', type=Path, metavar='DIR', help='type x again first, keeping the raw run in DIR (on /home: the disk image is copied there)')
    ap.add_argument('--raw', type=Path, metavar='DIR', help='only read again a run kept in DIR by --run')
    ap.add_argument('--tries', type=int, default=4, help='runs to take, at most, until one is films.json\'s (default 4)')
    args = ap.parse_args()
    repos = pins()
    films = json.loads((WHOLE / 'films.json').read_text(encoding='utf-8'))
    whole = json.loads((WHOLE / 'whole.json').read_text(encoding='utf-8'))
    if args.run or args.raw:
        for attempt in range(1, (args.tries if args.run else 1) + 1):
            if args.run:
                take_run(args.run)
            try:
                summary = summarize(args.run or args.raw, films, repos)
                break
            except NotTheRun as e:
                print(f'run {attempt}: not films.json\'s run: {e}', file=sys.stderr)
        else:
            sys.exit('no run was films.json\'s; record it again with whole/record_films.py, or try again')
        RUN.write_text(json.dumps(summary, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
        print(f'wrote {RUN} and the pictures in {OUT}')
    run = json.loads(RUN.read_text(encoding='utf-8'))
    if run['end'] != films['end'] or run['swaps'] != films['swaps']:
        sys.exit(f'run.json ({run["end"]:,} instructions) is not films.json\'s run ({films["end"]:,}): record.py --run DIR')
    if sorted(run['threads'].values()) != sorted(n for _, n in whole['threads']):
        sys.exit(f'run.json\'s threads {run["threads"]} are not the whole map\'s {whole["threads"]}')
    req = films['request']
    doc = json.loads(TRACE.read_text(encoding='utf-8'))
    out = {
        'title': '全体像：読むコードと、追う 1 回',
        'sources': sources(repos, '', 'runtime/MyEmulator', 'system/MyFirmware', 'system/MyKernel', 'system/MyOS', 'system/MyAppFramework', 'toolchain/MyStdLib'),
        'code': cut(EXCERPTS, repos),
        'facts': facts(repos),
        'films': {k: films[k] for k in ('date', 'sources', 'end', 'bands', 'irqs', 'swaps', 'seats', 'threads', 'typed', 'title_text', 'window', 'timer_interval_us', 'events')},
        'request': {'at': req['at'], 'swap': req['swap'], 'set_text': req['set_text']},
        'tick': {k: films['tick'][k] for k in ('at', 'switch', 'from', 'to')},
        'run': run,
        'marks': marks_of(doc, films),
        'trace': {'date': doc['date'], 'sources': doc['build']['sources'], 'events': len(doc['events'])},
        'whole': {'threads': whole['threads'], 'syscalls': whole['facts'].get('syscalls'), 'services': len(whole['facts'].get('os.services') or []),
                  'max_procs': whole['facts'].get('kernel.max_procs')},
    }
    OUT.mkdir(exist_ok=True)
    (OUT / 'chapter.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f"wrote {OUT / 'chapter.json'}: {len(out['code'])} excerpts, the run of {run['end']:,} instructions")


if __name__ == '__main__':
    main()
