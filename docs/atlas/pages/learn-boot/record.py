"""Records what chapter 3 「起動」 shows: the code it reads and the boot it follows, from PC = 0 to the desktop.

The code is cut from the commits the root pins (git show, not the working tree), by what the lines say, with
_course/excerpts.py.

The boot is recorded again here with the boot page's own recorder (docs/atlas/pages/boot/record.py, imported, not
changed): the emulator under --control-stdio with every watched call, interrupt, thread switch and frame logged,
from reset to the first frame after the desktop is ready. The document it builds is compared with the boot page's
data/boot.json, and the chapter keeps whether the two are the same. From the raw trace it also keeps what that
page drops: every interrupt with its cause, every switch, and each process's page directory; from the profile, the
instructions a few functions took over the whole boot.

Then short runs of the emulator on its own, with nothing but the firmware image and a copy of the disk, show what
the recording cannot: the registers after each of the first instructions, every instruction of the firmware, the
moment each block lands in RAM (zero one instruction before, the image's bytes one after), one entry of the
kernel's page tables instruction by instruction with the cost of a whole table, the kernel's page directory and
first table as memory holds them once paging is on, and the boot flow's SP when it becomes thread 0. These runs stop
before the kernel turns interrupts on, where nothing depends on the host's clock, so they give the same numbers
every time. (Past that point `--step` also stops at the first WFI the timer has not woken yet, which depends on
the host's clock: the boot itself is measured by the recording.)

    python3 docs/atlas/pages/learn-boot/record.py      # about half a minute; needs make build's outputs in build/
"""
from __future__ import annotations

import bisect
import datetime
import importlib.util
import json
import re
import struct
import subprocess
import sys
import tempfile
import types
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / 'data'
BUILD = ROOT / 'build'
BOOT_PAGE = HERE.parent / 'boot'
sys.path.insert(0, str(HERE.parent / '_course'))
from excerpts import cut, pins, show, sources  # noqa: E402

MYEMU = ROOT / 'runtime' / 'MyEmulator' / 'target' / 'release' / 'myemu'
REPOS = None   # the pinned commits, set by main()
FW_POLL_SCAN = 12   # instructions to look through for the loads of one pass of the firmware's poll loop
STACK_TOP, STACK_SHOWN = 0x20000000, 32   # the top of RAM, where the stack starts: the bytes kept after each first instruction
FRAMES = {'frame-01.png': 'screen-first.png', 'frame-02.png': 'screen-starting.png', 'frame-04.png': 'screen-terminal.png',
          'frame-10.png': 'screen-ready.png'}

# id: (repository, file, [pieces], language); the pieces are _course/excerpts.py's.
EXCERPTS = {
    # 1. power on
    'emu.load': ('runtime/MyEmulator', 'src/app.rs', [
        ('lines', 'const LOAD_ADDRESS: u32 = 0x0000_0000;', 'const LOAD_ADDRESS: u32 = 0x0000_0000;'),
        ('lines', 'let binary = read_binary_file(&args.input_file)?;', 'machine.set_instruction_pointer(LOAD_ADDRESS);')], 'rust'),
    'emu.rom': ('runtime/MyEmulator', 'src/machine/mod.rs', [('lines', '// ROM loading path is not wired up yet', 'pub fn load_rom(')], 'rust'),
    'emu.map': ('runtime/MyEmulator', 'src/constants.rs', [
        ('lines', 'pub const RAM_START: u32', 'pub const ROM_END_EXCLUSIVE'), ('lines', 'pub const IO_BASE: u32', 'pub const IO_BASE: u32')], 'rust'),
    'emu.reset': ('runtime/MyEmulator', 'src/machine/cpu.rs', [('fn', 'pub fn new() -> Self {')], 'rust'),
    'fw.start': ('system/MyFirmware', 'src/boot/stub.masm', [('lines', '__START__:', 'halt')], 'masm'),
    # 2. the firmware
    'fw.print': ('system/MyFirmware', 'src/fw/main.unsafe.mln', [
        ('lines', 'i32 SERIAL_TX_ADDR = 0x24000000;', 'i32 SERIAL_TX_ADDR = 0x24000000;'), ('fn', 'void print_str(str s) {')], 'mln'),
    'fw.load_block': ('system/MyFirmware', 'src/fw/main.unsafe.mln', [('fn', 'bool load_block(i32 block, i32 addr) {')], 'mln'),
    'emu.poll': ('runtime/MyEmulator', 'src/machine/run_loop.rs', [
        ('lines', 'if self.execution.service_ticks == 0 || self.cpu.waiting_for_interrupt {', 'if self.execution.service_ticks == 0 || self.cpu.waiting_for_interrupt {'),
        ('lines', 'self.poll_devices();', 'self.poll_devices();'),
        ('lines', 'self.execution.service_ticks = (self.execution.service_ticks + 1) % 1000;', 'self.execution.service_ticks = (self.execution.service_ticks + 1) % 1000;')], 'rust'),
    'emu.ssd': ('runtime/MyEmulator', 'src/machine/ssd.rs', [
        ('lines', 'SSD_CMD_READ | SSD_CMD_WRITE => {', 'self.status = SSD_STATUS_BUSY;'),
        ('fn', 'pub(super) fn service_ssd(&mut self) {')], 'rust'),
    'fw.main': ('system/MyFirmware', 'src/fw/main.unsafe.mln', [
        ('lines', 'i32 KERNEL_BASE = 0x00100000;', 'i32 BLOCK_BYTES = 65536;'), ('fn', 'export void fw_main() {')], 'mln'),
    'fw.jump': ('system/MyFirmware', 'src/fw/jump.masm', [('label', 'jump_to_kernel')], 'masm'),
    # 3. the kernel's first steps
    'os.stub': ('system/MyOS', 'src/boot/stub.masm', [('lines', '; The firmware jumps to the image', '  halt')], 'masm'),
    'os.init': ('system/MyOS', 'src/boot/main.unsafe.mln', [('fn', 'void kernel_init() {')], 'mln'),
    'os.arch': ('system/MyOS', 'src/boot/main.unsafe.mln', [('fn', 'void kernel_arch_init() {')], 'mln'),
    'k.heap': ('system/MyKernel', 'src/mm/heap.unsafe.mln', [('fn', 'export void init() {')], 'mln'),
    'k.heap_size': ('system/MyKernel', 'src/kernel/kernel_config.mln', [('lines', 'export const i32 HEAP_SIZE', 'export const i32 HEAP_SIZE')], 'mln'),
    'k.frames': ('system/MyKernel', 'src/mm/frames.unsafe.mln', [
        ('lines', 'export const i32 POOL_END', 'export const i32 POOL_END'), ('fn', 'void ensure_ready() {')], 'mln'),
    # 4. page tables
    'os.paging': ('system/MyOS', 'src/boot/main.unsafe.mln', [('fn', 'void enable_kernel_paging() {')], 'mln'),
    'k.alloc_page': ('system/MyKernel', 'src/mm/mmu.unsafe.mln', [('fn', 'export Option<i32> alloc_page() {')], 'mln'),
    'k.map_identity': ('system/MyKernel', 'src/mm/mmu.unsafe.mln', [('fn', 'Result<_, MmuError> map_identity_tables(')], 'mln'),
    'k.mem_write': ('system/MyKernel', 'src/mm/mem.unsafe.mln', [('fn', 'export void write_word(i32 addr, i32 value) {')], 'mln'),
    'k.build_identity': ('system/MyKernel', 'src/mm/mmu.unsafe.mln', [('fn', 'Result<_, MmuError> build_identity_tables(i32 pd_addr) {')], 'mln'),
    'k.share': ('system/MyKernel', 'src/mm/mmu.unsafe.mln', [('fn', 'export Result<_, MmuError> setup_identity_kernel_mapping(i32 pd_addr) {')], 'mln'),
    'k.enable_paging': ('system/MyKernel', 'src/mm/mmu.unsafe.mln', [('fn', 'export void enable_paging(i32 pd_addr) {')], 'mln'),
    # 5. the OS's parts
    'os.desktop': ('system/MyOS', 'src/ui/desktop.mln', [('lines', 'export void init() {', 'require_system_append(dom.append_child(root, sys));')], 'mln'),
    'std.blob': ('toolchain/MyStdLib', 'memory/blob.unsafe.mln', [
        ('lines', 'const i32 BLOB_MAX = 2048;', 'const i32 BLOB_MAX = 2048;'), ('fn', 'bool blob_ensure_table() {')], 'mln'),
    'os.install': ('system/MyOS', 'src/shell/app.mln', [
        ('fn', 'void install_app(str path, str type, bool single, str name, bool opens, str icon) {'), ('fn', 'void scan_disk() {')], 'mln'),
    'os.first_paint': ('system/MyOS', 'src/boot/main.unsafe.mln', [('lines', '// Paint the desktop once before interrupts are enabled.', 'compositor.paint_first_frame();')], 'mln'),
    'os.paint': ('system/MyOS', 'src/ui/compositor.unsafe.mln', [('fn', 'export void paint_first_frame() {')], 'mln'),
    # 6. interrupts and threads
    'k.sched_init': ('system/MyKernel', 'src/kernel/scheduler.unsafe.mln', [('fn', 'export void init() {')], 'mln'),
    'k.publish_boot': ('system/MyKernel', 'src/kernel/thread.unsafe.mln', [('fn', 'export void publish_boot(i32 slot) {')], 'mln'),
    'k.irq': ('system/MyKernel', 'src/arch/irq.unsafe.mln', [
        ('lines', ' * Until this is called', 'mem.write_word(IRQ_VECTOR_ADDR, hw_irq_vector_target());', 1),
        ('fn', 'export void enable() {')], 'mln'),
    'k.vector_target': ('system/MyKernel', 'src/arch/interrupt.masm', [('label', 'hw_irq_enable'), ('label', 'hw_irq_vector_target')], 'masm'),
    'emu.vector0': ('runtime/MyEmulator', 'src/machine/interrupts.rs', [
        ('lines', 'let trap = self.interrupts.pending_trap;', 'Err("Synchronous trap without a valid IRQ vector"', 4)], 'rust'),
    'os.tasks': ('system/MyOS', 'src/boot/main.unsafe.mln', [('lines', 'i32 TASK_STACK_BYTES = 16384;', 'case automation_task of')], 'mln'),
    'k.spawn_kthread': ('system/MyKernel', 'src/kernel/scheduler.unsafe.mln', [('fn', 'export Result<i32, SchedulerError> spawn_kernel_thread(')], 'mln'),
    'k.build_frame': ('system/MyKernel', 'src/arch/irq_frame.unsafe.mln', [
        ('fn', 'i32 build_frame(i32 stack_top, i32 pc, i32 sr, i32 bp, i32 arg0, i32 arg1) {'),
        ('fn', 'export i32 build_kernel(fn() -> void entry, i32 stack_top) {'),
        ('fn', 'export i32 build_user(i32 entry, i32 arg0, i32 arg1, i32 stack_top) {')], 'mln'),
    # 7. the first apps
    'os.launch': ('system/MyOS', 'src/boot/main.unsafe.mln', [('lines', '// Open a few apps at boot;', 'compositor.run();')], 'mln'),
    'os.spawn_file': ('system/MyOS', 'src/proc/console.unsafe.mln', [
        ('lines', 'export Result<Pid, SpawnError> spawn_file(Option<Pid> parent, str path) {', 'Pid pid = loader.spawn_from_buffer(parent, image.addr, size)?;')], 'mln'),
    'k.load_head': ('system/MyKernel', 'src/kernel/loader.unsafe.mln', [
        ('lines', '// 1. Create Page Directory and map kernel regions identity', 'i32 bss_size    = read_be32(code_ptr + 28);')], 'mln'),
    'k.load_map': ('system/MyKernel', 'src/kernel/loader.unsafe.mln', [
        ('lines', 'i32 USER_STACK_PAGES = 4;', 'i32 USER_STACK_PAGES = 4;'),
        ('lines', 'export const i32 USER_STACK_BASE', 'export const i32 USER_STACK_BASE'),
        ('lines', 'i32 code_base = entry_point & 0xFFFFF000;', 'map_segment(pd, USER_STACK_BASE, 0, USER_STACK_PAGES * 4096, PTE_USER_RW)?;')], 'mln'),
    'k.load_publish': ('system/MyKernel', 'src/kernel/loader.unsafe.mln', [
        ('lines', '// 5. Build the main thread', 'i32 sp = irq_frame.build_user(entry_point, 0, 0, kstack_top);'),
        ('lines', 'bool irq_state = irq.save_disable();', 'thread.publish_user(thread_slot, pid, sp, USER_STACK_TOP, kernel_stack, user_stack);')], 'mln'),
    # 8. the desktop
    'os.run': ('system/MyOS', 'src/ui/compositor.unsafe.mln', [('lines', 'export void run() {', 'scheduler.arm_notification(WAKE_BITS);')], 'mln'),
}

# What the figures name, by the source text that defines it: (repository, file, regex) → the number.
CONSTS = {
    'KERNEL_BLOCK': ('system/MyFirmware', 'src/fw/main.unsafe.mln', r'i32 KERNEL_BLOCK = (\d+);'),
    'KERNEL_BASE': ('system/MyFirmware', 'src/fw/main.unsafe.mln', r'i32 KERNEL_BASE = (0x[0-9A-Fa-f]+);'),
    'MAX_KERNEL_BLOCKS': ('system/MyFirmware', 'src/fw/main.unsafe.mln', r'i32 MAX_KERNEL_BLOCKS = (\d+);'),
    'BLOCK_BYTES': ('system/MyFirmware', 'src/fw/main.unsafe.mln', r'i32 BLOCK_BYTES = (\d+);'),
    'SERIAL_TX_ADDR': ('system/MyFirmware', 'src/fw/main.unsafe.mln', r'i32 SERIAL_TX_ADDR = (0x[0-9A-Fa-f]+);'),
    'SSD_CMD_ADDR': ('system/MyFirmware', 'src/fw/main.unsafe.mln', r'i32 SSD_CMD_ADDR\s*= (0x[0-9A-Fa-f]+);'),
    'SSD_BLOCK_ADDR': ('system/MyFirmware', 'src/fw/main.unsafe.mln', r'i32 SSD_BLOCK_ADDR\s*= (0x[0-9A-Fa-f]+);'),
    'SSD_ADDR_ADDR': ('system/MyFirmware', 'src/fw/main.unsafe.mln', r'i32 SSD_ADDR_ADDR\s*= (0x[0-9A-Fa-f]+);'),
    'SSD_STATUS_ADDR': ('system/MyFirmware', 'src/fw/main.unsafe.mln', r'i32 SSD_STATUS_ADDR = (0x[0-9A-Fa-f]+);'),
    'RAM_SIZE': ('runtime/MyEmulator', 'src/constants.rs', r'pub const RAM_SIZE: u32 = (0x[0-9A-Fa-f_]+);'),
    'ROM_START': ('runtime/MyEmulator', 'src/constants.rs', r'pub const ROM_START: u32 = (0x[0-9A-Fa-f_]+);'),
    'ROM_SIZE': ('runtime/MyEmulator', 'src/constants.rs', r'pub const ROM_SIZE: u32 = (0x[0-9A-Fa-f_]+);'),
    'IO_BASE': ('runtime/MyEmulator', 'src/constants.rs', r'pub const IO_BASE: u32 = (0x[0-9A-Fa-f_]+);'),
    'VRAM_BASE': ('runtime/MyEmulator', 'src/constants.rs', r'pub const VRAM_BASE: u32 = (0x[0-9A-Fa-f_]+);'),
    'IRQ_VECTOR_ADDR': ('system/MyKernel', 'src/arch/irq.unsafe.mln', r'i32 IRQ_VECTOR_ADDR = (0x[0-9A-Fa-f]+);'),
    'MIN_INSTRS_PER_TICK': ('runtime/MyEmulator', 'src/machine/timer.rs', r'const MIN_INSTRS_PER_TICK: u64 = ([\d_]+);'),
    'HEAP_SIZE': ('system/MyKernel', 'src/kernel/kernel_config.mln', r'HEAP_SIZE\s*= (0x[0-9A-Fa-f]+);'),
    'MAX_THREADS': ('system/MyKernel', 'src/kernel/kernel_config.mln', r'MAX_THREADS = (\d+);'),
    'POOL_END': ('system/MyKernel', 'src/mm/frames.unsafe.mln', r'POOL_END = (0x[0-9A-Fa-f]+);'),
    'KERNEL_RAM_SIZE': ('system/MyKernel', 'src/mm/mmu.unsafe.mln', r'i32 KERNEL_RAM_SIZE\s*= (0x[0-9A-Fa-f]+);'),
    'KERNEL_STACK_BASE': ('system/MyKernel', 'src/mm/mmu.unsafe.mln', r'i32 KERNEL_STACK_BASE = (0x[0-9A-Fa-f]+);'),
    'MMIO_SIZE': ('system/MyKernel', 'src/mm/mmu.unsafe.mln', r'i32 MMIO_SIZE\s*= (0x[0-9A-Fa-f]+);'),
    'VRAM_SIZE_MAPPED': ('system/MyKernel', 'src/mm/mmu.unsafe.mln', r'i32 VRAM_SIZE\s*= (0x[0-9A-Fa-f]+);'),
    'ENTRIES_PER_TABLE': ('system/MyKernel', 'src/mm/mmu.unsafe.mln', r'ENTRIES_PER_TABLE\s*= (\d+);'),
    'TASK_STACK_BYTES': ('system/MyOS', 'src/boot/main.unsafe.mln', r'i32 TASK_STACK_BYTES = (\d+);'),
    'BLOB_MAX': ('toolchain/MyStdLib', 'memory/blob.unsafe.mln', r'const i32 BLOB_MAX = (\d+);'),
    'USER_STACK_PAGES': ('system/MyKernel', 'src/kernel/loader.unsafe.mln', r'i32 USER_STACK_PAGES = (\d+);'),
    'USER_STACK_BASE': ('system/MyKernel', 'src/kernel/loader.unsafe.mln', r'USER_STACK_BASE = (0x[0-9A-Fa-f]+);'),
    'KSTACK_BYTES': ('system/MyKernel', 'src/kernel/loader.unsafe.mln', r'i32 KSTACK_BYTES = (\d+);'),
    'USER_HEAP_BASE': ('system/MyKernel', 'src/kernel/loader.unsafe.mln', r'i32 USER_HEAP_BASE\s*= (0x[0-9A-Fa-f]+);'),
    'SR_IE': ('system/MyKernel', 'src/arch/irq_frame.unsafe.mln', r'const i32 SR_IE = (0x[0-9A-Fa-f]+);'),
    'SR_USER': ('system/MyKernel', 'src/arch/irq_frame.unsafe.mln', r'const i32 SR_USER = (0x[0-9A-Fa-f]+);'),
    'MFS_LINK_BYTES': ('', 'tools/mkfs.py', r'PAYLOAD = BLOCK_SIZE - (\d+)'),
    'POLL_EVERY': ('runtime/MyEmulator', 'src/machine/run_loop.rs', r'service_ticks \+ 1\) % (\d+);'),
    'TIMER_ADDR': ('system/MyKernel', 'src/kernel/scheduler.unsafe.mln', r'i32 TIMER_ADDR = (0x[0-9A-Fa-f]+);'),
    'KERNEL_STACK_SIZE': ('system/MyKernel', 'src/mm/mmu.unsafe.mln', r'i32 KERNEL_STACK_SIZE = (0x[0-9A-Fa-f]+);'),
}


def consts(repos):
    out = {}
    for name, (repo, path, pattern) in CONSTS.items():
        m = re.search(pattern, show(repos, repo, path))
        if not m:
            sys.exit(f'{repo}/{path}: no {name} (the code moved; update CONSTS)')
        out[name] = int(m.group(1).replace('_', ''), 0)
    conf = show(repos, 'runtime/MyEmulator', 'config/hardware.conf')
    for key in ('display_width', 'display_height'):
        out[key] = int(re.search(rf'{key}\s*=\s*(\d+)', conf).group(1))
    return out


# ---- the emulator on its own: the firmware image and a copy of the disk, stopped by --step ----
def emu(disk, *args):
    done = subprocess.run([str(MYEMU), '-i', str(BUILD / 'firmware_linked.mbin'), '--disk', str(disk), '--headless', *map(str, args)],
                          capture_output=True, text=True, check=True, timeout=120)
    return done.stdout


REG = re.compile(r'^(R\d|SP|BP|PC|SR|LR): 0x([0-9A-F]{8})$', re.M)
TRACE = re.compile(r'PC: 0x([0-9A-F]{8}), Instruction: 0x([0-9A-F]{8}), (\w+) r1=0x([0-9A-F]+) r2=0x([0-9A-F]+) imm=0x([0-9A-F]+)')
MEM = re.compile(r'^0x([0-9A-F]{8}):((?: [0-9A-F]{2})+)$', re.M)


def regs(text):
    return {k: int(v, 16) for k, v in REG.findall(text)}


def trace(text):
    """Each instruction the trace printed: (pc, word, mnemonic, r1, r2, imm). The serial port's characters land at
    the start of trace lines, so the lines are found anywhere, not only at a line's start."""
    return [(int(a, 16), int(w, 16), m, int(r1, 16), int(r2, 16), int(i, 16)) for a, w, m, r1, r2, i in TRACE.findall(text)]


def memory(text):
    out = bytearray()
    for _, row in MEM.findall(text):
        out += bytes(int(x, 16) for x in row.split())
    return bytes(out)


def symbols(path):
    out = []
    for line in path.read_text(encoding='utf-8').splitlines():
        if line.startswith('0x'):
            addr, name = line.split()[:2]
            out.append((int(addr, 16), name))
    return sorted(out)


def lines_table(path):
    """The line table of a linked image: [(address, file, line)] in address order."""
    files, rows = {}, []
    for line in path.read_text(encoding='utf-8').splitlines():
        kind, _, rest = line.partition(' ')
        if kind == 'file':
            index, _, name = rest.partition(' ')
            files[index] = name
        elif kind == 'line':
            addr, index, number, _ = rest.split(' ')
            rows.append((int(addr, 16), files[index], int(number)))
    return sorted(rows)


def firmware(disk, fw_syms):
    """Every instruction the firmware runs, from reset to the kernel's first word."""
    sym = {n: a for a, n in fw_syms}
    steps = trace(emu(disk, '--trace', '--step', 30000))
    kernel_at = next(i for i, s in enumerate(steps) if s[0] == 0x00100000)
    steps = steps[:kernel_at]
    starts = [(a, n) for a, n in fw_syms if not n.startswith(('SERIAL', 'SSD', 'KERNEL', 'MAX', 'BLOCK', 'sv_', 's_', '__sections', '_end'))]
    def fn_of(pc):
        best = None
        for a, n in starts:
            if pc >= a:
                best = n
        return best
    by_fn = {}
    for s in steps:
        by_fn[fn_of(s[0])] = by_fn.get(fn_of(s[0]), 0) + 1
    # the poll loop: the instructions of load_block's `while (*p_status == SSD_STATUS_BUSY) { }`, from the line table
    rows = lines_table(BUILD / 'firmware_linked.mbin.lines')
    src = show(REPOS, 'system/MyFirmware', 'src/fw/main.unsafe.mln').split('\n')
    poll_line = next(i + 1 for i, t in enumerate(src) if 'while (*p_status == SSD_STATUS_BUSY)' in t)
    poll_pcs = set()
    for j, (addr, _f, number) in enumerate(rows):
        if number == poll_line:
            end = rows[j + 1][0] if j + 1 < len(rows) else addr + 4
            poll_pcs.update(range(addr, end, 4))
    head = min(poll_pcs)
    calls = [i for i, s in enumerate(steps) if s[0] == sym['load_block']]
    blocks = []
    for k, at in enumerate(calls):
        nxt = calls[k + 1] if k + 1 < len(calls) else len(steps)
        seg = steps[at:nxt]
        last = max(j for j, s in enumerate(seg) if sym['load_block'] <= s[0] < sym['main_fw_main'])
        blocks.append({'at': at, 'len': last + 1, 'polls': sum(1 for s in seg[:last + 1] if s[0] == head),
                       'poll_instr': sum(1 for s in seg[:last + 1] if s[0] in poll_pcs)})
    prints = [i for i, s in enumerate(steps) if s[0] == sym['print_str']]
    visits = [i for i, s in enumerate(steps) if s[0] == head]
    # a block lands at the device poll between the read of STATUS that still saw BUSY and the one that saw DONE.
    # In a pass of the loop the first load takes p_status from the frame and the second reads *p_status.
    for b in blocks:
        done = [v for v in visits if b['at'] < v < b['at'] + b['len']][-1]
        b['read'] = [j for j in range(done, done + FW_POLL_SCAN) if steps[j][2] == 'LD'][1]
    gaps = [b - a for a, b in zip(visits, visits[1:]) if b - a < 100]
    return {'total': len(steps), 'by_fn': by_fn, 'blocks': blocks, 'prints': prints, 'poll_line': poll_line,
            'poll_len': max(set(gaps), key=gaps.count), 'jump': next(i for i, s in enumerate(steps) if s[0] == sym['jump_to_kernel'])}


def first_steps(disk, n=12):
    """The registers at reset and after each of the first n instructions, with the instruction that ran."""
    ran = trace(emu(disk, '--trace', '--step', n))
    out = []
    for k in range(n + 1):
        text = emu(disk, '--step', k, '--mem', STACK_TOP - STACK_SHOWN, STACK_SHOWN)
        r = regs(text)
        step = {'n': k, **{key.lower(): r[key] for key in ('PC', 'SP', 'BP', 'LR', 'SR', 'R1', 'R5')},
                'stack': list(struct.unpack(f'>{STACK_SHOWN // 4}I', memory(text)))}
        if k < n:
            pc, word, mn, r1, r2, imm = ran[k]
            step.update({'at': pc, 'word': word, 'mn': mn})
        out.append(step)
    return out


def page_tables(disk, k_syms):
    """One entry of map_identity_tables instruction by instruction, a table's cost, and the directory once paging
    is on. The parts of the loop come from the kernel's line table: the `while` test, the statement that calls
    mem.write_word (no line of its own: it counts in the line before), the call, entry += PAGE_SIZE, and i++."""
    sym = {n: a for a, n in k_syms}
    rows = lines_table(BUILD / 'kernel_linked.mbin.lines')
    f, nxt = sym['map_identity_tables'], sym['build_identity_tables']
    mmu_src = show(REPOS, 'system/MyKernel', 'src/mm/mmu.unsafe.mln').split('\n')
    lno = lambda text, start=0: next(i + 1 for i in range(start, len(mmu_src)) if text in mmu_src[i])  # noqa: E731
    fn_line = lno('Result<_, MmuError> map_identity_tables(')
    test_line = lno('while (i < ENTRIES_PER_TABLE) {', fn_line)
    entry_line = lno('entry = entry + PAGE_SIZE;', fn_line)
    next_line = lno('i++;', entry_line - 1)
    table_line = lno('i32 pt = case alloc_page_uninitialized() of {', fn_line)
    own = [(a, n) for a, file, n in rows if f <= a < nxt and file.endswith('mmu.unsafe.mln')]
    spans = []
    for j, (a, n) in enumerate(own):
        spans.append((a, own[j + 1][0] if j + 1 < len(own) else nxt, n))
    test_rows = [s for s in spans if s[2] == test_line]
    def part(pc):
        if sym['mem_write_word'] <= pc < sym['mem_read_word']:
            return 'write'
        for a, b, n in spans:
            if a <= pc < b:
                if n == test_line:
                    return 'test' if (a, b, n) == test_rows[0] else 'call'
                if n == entry_line:
                    return 'entry'
                if n == next_line:
                    return 'next'
                return 'other'
        return 'other'
    steps = trace(emu(disk, '--trace', '--step', 360000))
    heads = [i for i, s in enumerate(steps) if s[0] == test_rows[0][0]]
    # one whole iteration inside a table, from one test of i to the next: the length most iterations have
    gaps = [y - x for x, y in zip(heads, heads[1:])]
    usual = max(set(gaps), key=gaps.count)
    j = next(i for i in range(len(gaps) // 2, len(gaps)) if gaps[i] == usual)
    a, b = heads[j], heads[j + 1]
    one = [{'pc': s[0], 'mn': s[2], 'part': part(s[0])} for s in steps[a:b]]
    # the store that writes the entry: the ST of mem.write_word's `*p = value;`
    mem_src = show(REPOS, 'system/MyKernel', 'src/mm/mem.unsafe.mln').split('\n')
    store_line = next(i + 1 for i, t in enumerate(mem_src) if '*p = value;' in t)
    w_rows = [(a2, n) for a2, file, n in rows if sym['mem_write_word'] <= a2 < sym['mem_read_word'] and file.endswith('mem.unsafe.mln')]
    s_from = next(a2 for a2, n in w_rows if n == store_line)
    for s in one:
        if s['part'] == 'write' and s['mn'] == 'ST' and s['pc'] >= s_from:
            s['store'] = True
    table_starts = [i for i, s in enumerate(steps) if s[0] == next(a2 for a2, _b, n in spans if n == table_line)]
    # the directory and the first table once enable_kernel_paging has returned (the boot page's marks)
    return one, table_starts, test_line, store_line


def main():
    global REPOS
    REPOS = repos = pins()
    spec = importlib.util.spec_from_file_location('boot_record', BOOT_PAGE / 'record.py')
    boot_rec = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(boot_rec)
    boot_page = json.loads((BOOT_PAGE / 'data' / 'boot.json').read_text(encoding='utf-8'))
    fw_syms = symbols(BUILD / 'firmware_linked.mbin.map')
    k_syms = symbols(BUILD / 'kernel_linked.mbin.map')
    ksym = {n: a for a, n in k_syms}
    pictures = {}
    with tempfile.TemporaryDirectory(prefix='learn-boot-') as temporary:
        tmp = Path(temporary)
        # ---- the boot, recorded again by the boot page's recorder ----
        run = boot_rec.trace.copy_build(BUILD, tmp / 'run')
        programs = boot_rec.trace.load_programs(run)
        raw, boot, end, frames, snapshot, log, begun, reset_colour = boot_rec.record(types.SimpleNamespace(myemu=MYEMU, build=BUILD), run)
        doc = boot_rec.build_document(raw, boot, end, frames, snapshot, log, programs, reset_colour)
        profile = json.loads((run / 'profile-end.json').read_text(encoding='utf-8'))
        doc['page_tables'] = boot_rec.page_table_entries(run, programs, profile)
        build = boot_rec.trace.build_info(run, programs)
        same = {k: doc.get(k) == boot_page.get(k) for k in ('end', 'marks', 'counts', 'lanes', 'calls', 'serial', 'swaps', 'page_tables')}
        # the profile: the instructions a few kernel functions took over the whole boot
        starts = [a for a, _ in k_syms]
        want = ('map_identity_tables', 'mem_write_word', 'mmu_alloc_page', 'blob_ensure_table', 'word_copy')
        totals = dict.fromkeys(want, 0)
        for h in profile['pc_hits']:
            i = bisect.bisect_right(starts, h['pc']) - 1
            if h['space'] == 0 and i >= 0 and k_syms[i][1] in totals:
                totals[k_syms[i][1]] += h['hits']
        del profile
        events = raw['events']
        irets = [e['retired'] for e in events if e['kind'] == 'iret']
        irqs = [[e['retired'], e['cause'], next((r for r in irets if r >= e['retired']), None)]
                for e in events if e['kind'] == 'irq' and e['retired'] <= end]
        switches = [[e['retired'], e.get('from'), e['thread']] for e in events if e['kind'] == 'switch' and e['retired'] <= end]
        spaces = {}
        for e in events:
            if e['space'] and e['thread'] >= 0:
                spaces.setdefault(str(e['thread']), e['space'])
        for name, keep in FRAMES.items():
            pictures[keep] = (run / name).read_bytes()
        # ---- the emulator on its own, on a fresh copy of the disk ----
        disk = tmp / 'disk.img'
        boot_rec.trace.copy_sparse(BUILD / 'disk.img', disk)
        steps = first_steps(disk)
        if steps[0]['sp'] != STACK_TOP:
            sys.exit(f'SP at reset is {steps[0]["sp"]:#x}, not {STACK_TOP:#x}: update STACK_TOP')
        fw = firmware(disk, fw_syms)
        # each block: the device poll it landed at, checked in RAM one instruction before and after
        every = consts(repos)['POLL_EVERY']
        image = (BUILD / 'kernel_linked.mbin').read_bytes()
        for i, b in enumerate(fw['blocks']):
            b['landed'] = b['read'] // every * every
            dest = 0x100000 + i * 65536
            was = memory(emu(disk, '--step', b['landed'], '--mem', dest, 16))
            now = memory(emu(disk, '--step', b['landed'] + 1, '--mem', dest, 16))
            if any(was) or now != image[i * 65536:i * 65536 + 16]:
                sys.exit(f'block {i} did not land between {b["landed"]} and {b["landed"] + 1} instructions: update record.py')
        before = memory(emu(disk, '--step', fw['blocks'][0]['landed'], '--mem', 0x100000, 16))
        after = memory(emu(disk, '--step', fw['blocks'][0]['landed'] + 1, '--mem', 0x100000, 16))
        fw['landed'] = fw['blocks'][0]['landed']
        at_kernel = regs(emu(disk, '--step', fw['total']))
        one, table_starts, test_line, store_line = page_tables(disk, k_syms)
        paging_end = doc['marks']['paging_end']
        # the boot flow's SP when scheduler.init makes it seat 0 (before interrupts are on: the same every run)
        sp_at_scheduler = regs(emu(disk, '--step', doc['marks']['scheduler']))['SP']
        # where enable_paging put the directory: PDBR is not a register the run prints, so the directory is the
        # first frame (frames.mln hands them out from the first one after the heap, and it is the first asked for)
        heap_end = ((ksym['_end'] + 3) & ~3) + consts(repos)['HEAP_SIZE']
        kpd = (heap_end + 4095) & ~4095
        dir_words = struct.unpack('>1024I', memory(emu(disk, '--step', paging_end, '--mem', kpd, 4096)))
        first_table = dir_words[0] & 0xFFFFF000
        table = struct.unpack('>1024I', memory(emu(disk, '--step', paging_end, '--mem', first_table, 4096)))
        template = struct.unpack('>1024I', memory(emu(disk, '--step', paging_end, '--mem', kpd + 4096, 4096)))
        with open(disk, 'rb') as d:
            d.seek(16000 * 65536)
            on_disk = d.read(len(image))
    c = consts(repos)
    if not dir_words[0] & 1 or dir_words != template:
        sys.exit(f'the page directory is not the first frame ({kpd:#x}) any more, or differs from its template: update record.py')
    kmap = (BUILD / 'kernel_linked.mbin.map').read_text(encoding='utf-8')
    fmap = (BUILD / 'firmware_linked.mbin.map').read_text(encoding='utf-8')
    span = lambda text, what: [int(x, 16) for x in re.search(rf'# {what}: (0x[0-9a-f]+) \.\. (0x[0-9a-f]+)', text).groups()]  # noqa: E731
    apps = {}
    for name in ('editor', 'terminal', 'sh'):
        b = (BUILD / 'user' / f'{name}.mbin').read_bytes()
        apps[name] = {'size': len(b), 'head': list(struct.unpack('>9I', b[:36]))}
    fns = doc['fns']
    calls = [[fns[x[1]][0], x[0], x[2], x[3], x[4]] + ([1] if len(x) > 5 else []) for x in doc['calls']
             if fns[x[1]][0] != 'dom.create_node' or x[2] < doc['marks']['install']]
    out = {
        'title': '起動：読むコードと、追う 1 回',
        'sources': sources(repos, '', 'system/MyFirmware', 'system/MyKernel', 'system/MyOS', 'runtime/MyEmulator', 'toolchain/MyStdLib'),
        'code': cut(EXCERPTS, repos),
        'consts': c,
        'run': {'date': datetime.datetime.now().astimezone().isoformat(timespec='seconds'), 'build': build,
                'same_as_boot_page': same, 'boot_page_date': boot_page.get('date'),
                'end': doc['end'], 'stopped': doc['stopped'], 'marks': doc['marks'], 'counts': doc['counts'],
                'lanes': [{k: l[k] for k in ('key', 'total', 'runs')} for l in doc['lanes']],
                'calls': calls, 'serial': doc['serial'], 'swaps': doc['swaps'], 'page_tables': doc['page_tables'],
                'irqs': irqs, 'switches': switches, 'spaces': spaces, 'profile': totals, 'ready': doc['ready']},
        'reset': steps,
        'fw': {**fw, 'bytes': (BUILD / 'firmware_linked.mbin').stat().st_size, 'text': span(fmap, 'text'), 'data': span(fmap, 'data'),
               'syms': {n: a for a, n in fw_syms if n in ('__START__', 'print_str', 'load_block', 'main_fw_main', 'jump_to_kernel')},
               'before': before.hex(), 'after': after.hex(), 'at_kernel': {k.lower(): v for k, v in at_kernel.items()}},
        'kernel': {'size': len(image), 'on_disk_same': on_disk == image, 'words': list(struct.unpack('>4I', image[:16])),
                   'text': span(kmap, 'text'), 'data': span(kmap, 'data'), 'end': ksym['_end'],
                   'syms': {n: ksym[n] for n in ('kernel_main', 'kernel_init', 'irq_dispatch_entry', 'shell_run', 'automation_ui_run',
                                                  'idle_main', 'compositor_run', 'map_identity_tables', 'mem_write_word')}},
        'paging': {'one': one, 'test_line': test_line, 'store_line': store_line, 'table_starts': table_starts,
                   'kpd': kpd, 'template': kpd + 4096, 'sp_at_scheduler': sp_at_scheduler, 'dir': [[i, w] for i, w in enumerate(dir_words) if w & 1],
                   'table': {'at': first_table, 'first': list(table[:4]), 'last': table[1023], 'valid': sum(1 for w in table if w & 1)}},
        'apps': apps,
    }
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob('*.png'):
        old.unlink()
    for name, data in pictures.items():
        (OUT / name).write_bytes(data)
    (OUT / 'chapter.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f"wrote {OUT / 'chapter.json'}: {len(out['code'])} excerpts, ready at {doc['end']:,}; "
          f"the boot page's recording: {'the same' if all(same.values()) else 'differs in ' + ', '.join(k for k, v in same.items() if not v)}")


if __name__ == '__main__':
    main()
