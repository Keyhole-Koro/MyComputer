"""Records what the chapter 「メモリ：番地は誰のものか」 shows: the code it reads, and the page tables it walks.

The code is cut from the commits the root pins (git show, not the working tree), by what the lines say, with
_course/excerpts.py, so the excerpts follow the code when it moves; a marker that no longer matches stops this.

The event is the whole map's run (docs/atlas/pages/whole/data/films.json): x typed into the Editor. Chapter 4・5
follows the timer interrupt that gave the CPU back to the Editor; this chapter takes the moment that interrupt
wrote the Editor's page directory into PDBR, and the first thing the Editor did with the CPU: fetch the instruction
after its syscall, sys_wait_notification + 8, through its page tables. films.json has the instructions of that
interrupt; it has no page tables. So this runs the same scene again (the build's images on a copy of its disk,
the Editor raised, its text clicked, x typed with every call traced, as record_films.py does), finds the same
interrupt in that run, and then, with the guest standing still, reads physical memory with myemu's memory.read
(no MMU walk, no accessed bits, nothing changes): the kernel's process table (process.g_procs), its thread table
(thread.g_threads), the frame pool (frames.g_first, g_next, g_free, g_free_count), the kernel's shared page
directory (mmu.g_shared_pd), every process's page directory, every table they point at, and the words the walks
end on. The tables the boot makes do not move from run to run: the same frames are handed out in the same order.

    python3 docs/atlas/pages/learn-memory/record.py                  # about a minute: runs the system once
    python3 docs/atlas/pages/learn-memory/record.py --keep DIR       # and keep the raw run (trace, memory) in DIR
    python3 docs/atlas/pages/learn-memory/record.py --raw DIR        # only re-read a kept run
    python3 docs/atlas/pages/learn-memory/record.py --walk 0x4001EB54   # boot, then walk one address in each process
"""
from __future__ import annotations

import argparse
import datetime
import json
import re
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / 'data'
WHOLE = HERE.parent / 'whole'
SANDBOX = ROOT / 'build' / 'course-sandbox' / 'learn-memory'
sys.path.insert(0, str(HERE.parent / '_course'))
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
sys.path.insert(0, str(WHOLE))
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True
from excerpts import cut, pins, show, sources  # noqa: E402
from myprofiler import session, trace  # noqa: E402

MYEMU = ROOT / 'runtime' / 'MyEmulator' / 'target' / 'release' / 'myemu'
PAGE = 4096
# peek.py's program reads one word at each of these: its own code, nothing, the kernel's code
PROBES = [0x40000000, 0x50000000, 0x00100000, 0x40001000]
# record.py --walk at each of these, as the chapter's first exercise shows it: the Editor's instruction, the heap
WALKS = [0x4001EB54, 0x41000000]
READ_MAX = 64 * 1024        # what one memory.read answers at most
V, W, X, U, A, D = 0x01, 0x02, 0x04, 0x08, 0x10, 0x20
# Option<Process> in g_procs, a word each (see docs/atlas/pages/memory/record.py): the Option's tag, then Process as
# the compiler lays it out, every variant's payload in words of its own.
PROC_WORDS = 17
PROC_FIELDS = {'some': 0, 'pid': 1, 'has_parent': 2, 'parent': 3, 'state': 4, 'pdbr': 11, 'heap_break': 12}
# Option<Thread> in g_threads: the tag; tid; owner (tag, pid); state (tag, then Blocked's WaitReason: tag, Sleep 1,
# Notification 3, Join 1, Futex 3, then Exiting 1, Zombie 1); saved_kernel_sp; saved_user_sp; kernel_stack (base,
# bytes, owned); user_stack (tag, slot, mapped_base, mapped_bytes); joiner_tid (tag, tid); pending; armed; result.
THREAD_WORDS = 30
THREAD_FIELDS = {'some': 0, 'tid': 1, 'owner_user': 2, 'owner_pid': 3, 'state': 4, 'saved_kernel_sp': 16, 'saved_user_sp': 17,
                 'kstack_base': 18, 'kstack_bytes': 19, 'ustack_some': 21, 'ustack_base': 23, 'ustack_bytes': 24}
# irq_trampoline's frame (system/MyKernel/src/arch/irq_frame.unsafe.mln): r7 .. r0, bp, lr, copies, bp, lr, SR, PC.
FRAME = ['r7', 'r6', 'r5', 'r4', 'r3', 'r2', 'r1', 'r0', 'bp', 'lr', 'SR*', 'PC*', 'bp*', 'lr*', 'SR', 'PC']

# id: (repository, file, [pieces], language); the pieces are _course/excerpts.py's.
EMU, KER, OS_, STD = 'runtime/MyEmulator', 'system/MyKernel', 'system/MyOS', 'toolchain/MyStdLib'
EXCERPTS = {
    'k.switch_pdbr': (KER, 'src/kernel/scheduler.unsafe.mln', [('lines', 'Option<i32> next = find_next_runnable(start, count);', 'thread.saved_kernel_sp(slot);', 1)], 'mln'),
    'emu.mmio_pdbr': (EMU, 'src/machine/memory_bus.rs', [('lines', 'MMU_CTRL_ADDR => self.memory.mmu.set_enabled', 'KERNEL_SP_ADDR => self.memory.mmu.kernel_sp = value,')], 'rust'),
    'emu.set_pdbr': (EMU, 'src/machine/mmu.rs', [('lines', 'const TLB_SIZE: usize = 64;', 'const TLB_SIZE: usize = 64;'),
                                                 ('lines', 'pub fn flush_tlb(&mut self) {', 'pub fn set_enabled(&mut self, val: bool) {', -1)], 'rust'),
    'emu.tlb_entry': (EMU, 'src/machine/mmu.rs', [('lines', 'struct TlbEntry {', '}')], 'rust'),
    'std.wait': (STD, 'platform/myos/syscall.masm', [('lines', '; SyscallStatus sys_wait_notification(', '  mov pc, lr')], 'masm'),
    'emu.fetch': (EMU, 'src/machine/memory_bus.rs', [('fn', 'pub(super) fn translate_addr('), ('fn', 'pub(super) fn fetch_instruction(&mut self)')], 'rust'),
    'emu.split': (EMU, 'src/machine/mmu.rs', [('lines', 'let vpn = vaddr >> 12;', 'let offset = vaddr & (PAGE_SIZE - 1);'),
                                              ('lines', '// Two-level Page Table Walk', 'let pti = ((vaddr >> 12) & 0x3FF) as usize;')], 'rust'),
    'k.layout': (KER, 'src/mm/mmu.unsafe.mln', [('lines', '// 32-bit Virtual Address breakdown:', '//   [0]     : Valid (V)')], 'mln'),
    'emu.pde': (EMU, 'src/machine/mmu.rs', [('lines', '// 1. Page Directory Entry (PDE)', 'let pde_addr = (self.pdbr as usize) + pdi * 4;'),
                                            ('lines', 'let pde = u32::from_be_bytes([', 'if is_user && (pde & PTE_USER == 0) {', 4)], 'rust'),
    'emu.pte': (EMU, 'src/machine/mmu.rs', [('lines', '// 2. Page Table Entry (PTE)', 'let pte_addr = pt_base + pti * 4;'),
                                            ('lines', 'let mut pte = u32::from_be_bytes([', 'if (pte & PTE_VALID) == 0 {', 7)], 'rust'),
    'emu.perm': (EMU, 'src/machine/mmu.rs', [('lines', 'if is_user && (pte & PTE_USER == 0) {', 'if access == AccessType::Execute && (pte & PTE_EXEC == 0) {', 7)], 'rust'),
    'emu.ad': (EMU, 'src/machine/mmu.rs', [('lines', '// Mark Accessed & Dirty bits', 'Ok(pfn | offset)')], 'rust'),
    'emu.bits': (EMU, 'src/constants.rs', [('lines', 'pub const PTE_VALID: u32', 'pub const PTE_DIRTY: u32')], 'rust'),
    'emu.tlb_hit': (EMU, 'src/machine/mmu.rs', [('fn', 'fn tlb_lookup(&self, vpn: u32)'),
                                                ('lines', '// Check TLB cache', 'let flags = entry.flags;'),
                                                ('lines', 'return Ok(entry.pfn | offset);', 'return Ok(entry.pfn | offset);')], 'rust'),
    'k.loader_flags': (KER, 'src/kernel/loader.unsafe.mln', [('lines', 'i32 PTE_USER_RX     = 0x0D;', 'i32 PTE_USER_RW     = 0x0B;')], 'mln'),
    'k.user_mapping': (KER, 'src/mm/mmu.unsafe.mln', [('fn', 'export Option<i32> user_mapping(i32 pd_addr, i32 vaddr)')], 'mln'),
    'k.share': (KER, 'src/mm/mmu.unsafe.mln', [('fn', 'export Result<_, MmuError> setup_identity_kernel_mapping(i32 pd_addr)')], 'mln'),
    'k.identity': (KER, 'src/mm/mmu.unsafe.mln', [('lines', 'i32 KERNEL_RAM_BASE   = 0x00000000;', 'i32 VRAM_SIZE'),
                                                  ('fn', 'Result<_, MmuError> build_identity_tables(i32 pd_addr)')], 'mln'),
    'k.pool': (KER, 'src/mm/frames.unsafe.mln', [('fn', 'void ensure_ready()'), ('fn', 'export Option<i32> alloc()')], 'mln'),
    'k.spawn': (KER, 'src/kernel/loader.unsafe.mln', [('lines', '// 1. Create Page Directory and map kernel regions identity', 'mmu.setup_identity_kernel_mapping(pd)?;'),
                                                       ('lines', 'i32 code_base = entry_point & 0xFFFFF000;', 'map_segment(pd, USER_STACK_BASE, 0, USER_STACK_PAGES * 4096, PTE_USER_RW)?;')], 'mln'),
    'k.map_segment': (KER, 'src/kernel/loader.unsafe.mln', [('lines', 'Result<_, LoaderError> map_segment(', 'else { got = mmu.alloc_page(); }'),
                                                             ('lines', 'if (src_ptr != 0) {', 'mem.copy_words(frame, src_ptr + offset, chunk / 4);'),
                                                             ('lines', 'Result<_, MmuError> mapped = mmu.map_page(pd, vaddr_base + offset, frame, pte_flags);',
                                                              'Result<_, MmuError> mapped = mmu.map_page(pd, vaddr_base + offset, frame, pte_flags);')], 'mln'),
    'k.map_page': (KER, 'src/mm/mmu.unsafe.mln', [('fn', 'Result<i32, MmuError> get_or_create_page_table('), ('fn', 'export Result<_, MmuError> map_page(')], 'mln'),
    'k.sbrk': (KER, 'src/kernel/syscall.unsafe.mln', [('lines', 'i32 first_new_page = cur_page;', 'Result<_, MmuError> map_res = mmu.map_page(pd, cur_page, frame, PTE_USER_RW);')], 'mln'),
    'emu.fault': (EMU, 'src/machine/run_loop.rs', [('lines', 'let instruction = match self.fetch_instruction() {', 'return Ok(StepOutcome::Faulted);'),
                                                   ('lines', 'Err(super::cpu::CpuError::Fault(fault)) => {', 'return Ok(StepOutcome::Faulted);')], 'rust'),
    'emu.raise': (EMU, 'src/machine/memory_bus.rs', [('fn', 'pub(super) fn raise_mmu_fault(&mut self, fault: MmuFault)')], 'rust'),
    'emu.record_fault': (EMU, 'src/machine/mmu.rs', [('fn', 'pub fn record_fault(&mut self, fault: MmuFault)')], 'rust'),
    'emu.trap': (EMU, 'src/machine/interrupts.rs', [('lines', 'let trap = self.interrupts.pending_trap;', 'return Ok(());', 1)], 'rust'),
    'k.fault': (KER, 'src/kernel/irq_dispatch.unsafe.mln', [('lines', 'if (cause & IRQ_CAUSE_PRIVILEGE_VIOLATION) {', 'debug.printf("irq: fault addr'),
                                                            ('lines', 'if (cause & IRQ_CAUSE_PAGE_FAULT) {', 'if (cause & IRQ_CAUSE_ILLEGAL_INSTRUCTION) {', -2)], 'mln'),
    'k.user_access': (KER, 'src/kernel/user_access.unsafe.mln', [('lines', '// A process names its memory to a syscall by address', '// directory is installed.')], 'mln'),
    'os.boot_paging': (OS_, 'src/boot/main.unsafe.mln', [('fn', 'void enable_kernel_paging()')], 'mln'),
}


def constants(text, names, where):
    """`i32 NAME = 0x...;` (or `const i32`, `export const i32`) from a MyLang source."""
    out = {}
    for name in names:
        m = re.search(r'\bi32\s+' + name + r'\s*=\s*(0x[0-9A-Fa-f]+|\d+)\s*;', text)
        if not m:
            raise SystemExit(f'{where}: no constant {name}')
        out[name] = int(m.group(1), 0)
    return out


def facts(repos):
    """The numbers the chapter reads from the code, at the pinned commits."""
    c = {}
    mmu = show(repos, KER, 'src/mm/mmu.unsafe.mln')
    c.update(constants(mmu, ['PAGE_SIZE', 'ENTRIES_PER_TABLE', 'KERNEL_RAM_BASE', 'KERNEL_RAM_SIZE', 'KERNEL_STACK_BASE', 'KERNEL_STACK_SIZE',
                             'MMIO_BASE', 'MMIO_SIZE', 'VRAM_BASE', 'VRAM_SIZE', 'MMU_PDBR_ADDR', 'MMU_CTRL_ADDR', 'MMU_FAULT_ADDR',
                             'MMU_FAULT_STATUS_ADDR', 'PTE_VALID', 'PTE_WRITABLE', 'PTE_EXEC', 'PTE_USER', 'PTE_ACCESSED', 'PTE_DIRTY'], 'mmu.unsafe.mln'))
    c.update(constants(show(repos, KER, 'src/mm/frames.unsafe.mln'), ['POOL_END', 'FRAME_BYTES'], 'frames.unsafe.mln'))
    c.update(constants(show(repos, KER, 'src/kernel/loader.unsafe.mln'),
                       ['USER_STACK_PAGES', 'USER_STACK_BASE', 'USER_STACK_TOP', 'USER_HEAP_BASE', 'PTE_USER_RX', 'PTE_USER_RW', 'KSTACK_BYTES'], 'loader.unsafe.mln'))
    c.update(constants(show(repos, KER, 'src/kernel/kernel_config.mln'), ['MAX_PROCS', 'MAX_THREADS', 'HEAP_SIZE'], 'kernel_config.mln'))
    c.update(constants(show(repos, KER, 'src/kernel/irq_dispatch.unsafe.mln'), ['IRQ_CAUSE_PAGE_FAULT', 'IRQ_CAUSE_PRIVILEGE_VIOLATION'], 'irq_dispatch'))
    rs = show(repos, EMU, 'src/machine/mmu.rs')
    for name in ('Read', 'Write', 'Execute'):
        m = re.search(r'\b' + name + r' = (\d+),', rs)
        if not m:
            raise SystemExit(f'mmu.rs: no AccessType::{name}')
        c['ACCESS_' + name.upper()] = int(m.group(1))
    m = re.search(r'self\.fault_status = (\d+); // 3 = Privilege Violation', rs)
    if not m:
        raise SystemExit('mmu.rs: no privilege fault status')
    c['ACCESS_PRIVILEGE'] = int(m.group(1))
    m = re.search(r'const TLB_SIZE: usize = (\d+);', rs)
    if not m:
        raise SystemExit('mmu.rs: no TLB_SIZE')
    c['TLB_SIZE'] = int(m.group(1))
    consts = show(repos, EMU, 'src/constants.rs')
    for name in ('RAM_SIZE', 'ROM_START', 'IO_BASE', 'VRAM_BASE'):
        m = re.search(r'pub const ' + name + r': u32 = (0x[0-9A-Fa-f_]+)', consts)
        if not m:
            raise SystemExit(f'constants.rs: no {name}')
        c['emu.' + name] = int(m.group(1).replace('_', ''), 16)
    if c['PAGE_SIZE'] != PAGE:
        raise SystemExit(f'PAGE_SIZE is {c["PAGE_SIZE"]}, this recorder reads 4 KiB pages')
    return c


def symbol_map(image):
    """Every address in an image's .map: {symbol: address}, and the text and data ranges."""
    out, ranges = {}, {}
    for line in image.with_name(image.name + '.map').read_text(encoding='utf-8').splitlines():
        m = re.match(r'# (text|data): 0x([0-9a-fA-F]+) \.\. 0x([0-9a-fA-F]+)', line)
        if m:
            ranges[m.group(1)] = [int(m.group(2), 16), int(m.group(3), 16)]
        elif line.startswith('0x'):
            address, _, symbol = line.partition(' ')
            out[symbol] = int(address, 16)
    return out, ranges


def kernel_symbol(symbols, name, module):
    hits = [a for s, a in symbols.items() if s == name or s.startswith(f'{name}{trace.PRIVATE_MARK}{module}:')]
    if len(hits) != 1:
        raise SystemExit(f'kernel map: {name} of {module} is at {len(hits)} places')
    return hits[0]


def mbin_header(image):
    head = image.read_bytes()[:32]
    word = lambda at: int.from_bytes(head[at:at + 4], 'big')  # noqa: E731
    return {'entry': word(8), 'text_offset': word(12), 'text_size': word(16), 'data_offset': word(20), 'data_size': word(24), 'bss_size': word(28)}


class Memory:
    """Physical RAM through memory.read, a page at a time, each page read once."""

    def __init__(self, os):
        self.os = os
        self.pages: dict[int, bytes] = {}
        self.requests = 0

    def read(self, address, length):
        self.requests += 1
        return bytes.fromhex(self.os._request('memory.read', {'address': address, 'length': length})['hex'])

    def fetch(self, frames):
        todo = sorted(set(f for f in frames if f not in self.pages))
        i = 0
        while i < len(todo):
            j = i
            while j + 1 < len(todo) and todo[j + 1] == todo[j] + PAGE and (todo[j + 1] - todo[i]) < READ_MAX:
                j += 1
            blob = self.read(todo[i], todo[j] - todo[i] + PAGE)
            for k in range(i, j + 1):
                self.pages[todo[k]] = blob[(todo[k] - todo[i]):(todo[k] - todo[i]) + PAGE]
            i = j + 1

    def word(self, address):
        frame = address & ~0xFFF
        self.fetch([frame])
        at = address & 0xFFF
        return int.from_bytes(self.pages[frame][at:at + 4], 'big')

    def words(self, frame):
        self.fetch([frame])
        p = self.pages[frame]
        return [int.from_bytes(p[i:i + 4], 'big') for i in range(0, PAGE, 4)]


def read_machine(mem, at, c, procs_bytes):
    """Everything the chapter shows from the stopped machine: {name: value}, all of it plain data."""
    out = {'variables': {k: v for k, v in at.items()}}
    out['shared_pd'] = mem.word(at['shared_pd'])
    out['pool'] = {k: mem.word(at[k]) for k in ('first', 'next', 'free', 'free_count')}
    out['heap_base'] = mem.word(at['heap_base'])
    table = mem.read(at['procs'], procs_bytes)
    procs = []
    for slot in range(c['MAX_PROCS']):
        w = [int.from_bytes(table[(slot * PROC_WORDS + i) * 4:(slot * PROC_WORDS + i) * 4 + 4], 'big') for i in range(PROC_WORDS)]
        if not w[0]:
            continue
        p = {k: w[i] for k, i in PROC_FIELDS.items() if k != 'some'}
        p['slot'] = slot
        p['parent'] = p['parent'] if p.pop('has_parent') else None
        if p['pid'] & 31 != slot + 1:   # a pid is generation << 5 | slot + 1 (process.mln)
            raise SystemExit(f'g_procs slot {slot} holds pid {p["pid"]}: the layout of Process changed; update PROC_FIELDS')
        procs.append(p)
    out['procs'] = procs
    threads = mem.read(at['threads'], c['MAX_THREADS'] * THREAD_WORDS * 4)
    tcbs = []
    for slot in range(c['MAX_THREADS']):
        w = [int.from_bytes(threads[(slot * THREAD_WORDS + i) * 4:(slot * THREAD_WORDS + i) * 4 + 4], 'big') for i in range(THREAD_WORDS)]
        if not w[0]:
            continue
        t = {k: w[i] for k, i in THREAD_FIELDS.items() if k != 'some'}
        t['slot'] = slot
        tcbs.append(t)
    out['threads'] = tcbs
    # every directory: the kernel's, the boot one (the pool's first frame) and each process's; every table they name
    dirs = {}
    for pd in dict.fromkeys([out['shared_pd'], out['pool']['first']] + [p['pdbr'] for p in procs if p['pdbr']]):
        dirs[pd] = mem.words(pd)
    tables = {}
    for words in dirs.values():
        for e in words:
            if e & V:
                tables[e & 0xFFFFF000] = None
    mem.fetch(tables)
    out['dirs'] = {pd: words for pd, words in dirs.items()}
    out['tables'] = {t: mem.words(t) for t in tables}
    # the user pages, to tell each process's program by its text
    user = sorted({e & 0xFFFFF000 for words in dirs.values() for pde in words if pde & V and pde & U
                   for e in out['tables'][pde & 0xFFFFF000] if e & V and e & U})
    mem.fetch(user)
    out['user_pages'] = {f: mem.pages[f].hex() for f in user}
    # each user thread's saved frame, when it is parked in the kernel
    for t in tcbs:
        sp = t['saved_kernel_sp']
        if t['owner_user'] and sp and sp & 3 == 0 and sp < c['emu.RAM_SIZE'] - 64:
            t['frame'] = [mem.word(sp + 4 * i) for i in range(16)]
    return out


def drive(run, programs, args, desktop=False):
    """Types x into the Editor with every call traced, as record_films.drive does, then reads the stopped machine.
    Leaves trace.json, meta.json and machine.json in run."""
    sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
    from mydomtester import MyOS, MyOSError, expect  # noqa: E402
    c = args.facts
    ksyms, kranges = symbol_map(run / 'kernel_linked.mbin')
    at = {
        'procs': kernel_symbol(ksyms, 'g_procs', 'process'),
        'threads': kernel_symbol(ksyms, 'g_threads', 'thread'),
        'shared_pd': kernel_symbol(ksyms, 'g_shared_pd', 'mmu'),
        'first': kernel_symbol(ksyms, 'g_first', 'frames'),
        'next': kernel_symbol(ksyms, 'g_next', 'frames'),
        'free': kernel_symbol(ksyms, 'g_free', 'frames'),
        'free_count': kernel_symbol(ksyms, 'g_free_count', 'frames'),
        'heap_base': kernel_symbol(ksyms, 'g_heap_base', 'heap'),
    }
    procs_bytes = min(a for a in ksyms.values() if a > at['procs']) - at['procs']
    if procs_bytes != c['MAX_PROCS'] * PROC_WORDS * 4:
        raise SystemExit(f'g_procs is {procs_bytes} bytes, not {c["MAX_PROCS"]} entries of {PROC_WORDS} words: update PROC_FIELDS')
    threads_bytes = min(a for a in ksyms.values() if a > at['threads']) - at['threads']
    if threads_bytes != c['MAX_THREADS'] * THREAD_WORDS * 4:
        raise SystemExit(f'g_threads is {threads_bytes} bytes, not {c["MAX_THREADS"]} entries of {THREAD_WORDS} words: update THREAD_FIELDS')
    trace.thread_variable(run)
    flags = [*session.emulator_arguments(run, run / 'profile.json'), '--timer-interval', str(trace.TIMER_INTERVAL_US)]
    started = time.monotonic()
    with MyOS.launch(run / 'firmware_linked.mbin', disk=run / 'disk.img', myemu_path=args.myemu, extra_args=flags) as os:
        try:
            os._request('memory.read', {'address': at['procs'], 'length': 4})
        except MyOSError as error:
            raise SystemExit(f'{args.myemu} cannot read memory ({error}); rebuild runtime/MyEmulator') from error
        expect(os.get_by_role('window', name='Editor')).to_be_visible()
        expect(os.get_by_role('window', name='Terminal')).to_be_visible()
        if desktop:
            mem = Memory(os)
            machine = read_machine(mem, at, c, procs_bytes)
            return machine, list(os._log)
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
        shown = os.snapshot()
        title = {'before': window.text, 'after': trace.node(shown, role='window', name='Editor').text}
        if not title['after'].startswith('*'):
            raise SystemExit(f'the Editor never marked its title: {title}')
        ran = time.monotonic() - started
        # From here on only memory.read: the guest stands still, so all of it is one moment.
        mem = Memory(os)
        machine = read_machine(mem, at, c, procs_bytes)
        machine['reads'] = mem.requests
        log = list(os._log)
    meta = {'typed': 'x', 'title': title, 'window': {'id': window.id}, 'seconds': round(ran), 'kernel_ranges': kranges,
            'date': datetime.datetime.now().astimezone().isoformat(timespec='seconds'), 'log': log}
    (run / 'meta.json').write_text(json.dumps(meta), encoding='utf-8')
    (run / 'machine.json').write_text(json.dumps(machine), encoding='utf-8')
    return machine, log


# ---- reading the run ----

def walk(machine, pd, va):
    """The MMU's walk of va in directory pd, as mmu.rs does it, on the words read from the machine."""
    pdi, pti, off = (va >> 22) & 0x3FF, (va >> 12) & 0x3FF, va & 0xFFF
    out = {'va': va, 'pdbr': pd, 'pdi': pdi, 'pti': pti, 'off': off, 'pde_addr': pd + pdi * 4}
    pde = machine['dirs'][pd][pdi]
    out['pde'] = pde
    if not pde & V:
        return out
    table = pde & 0xFFFFF000
    out['table'] = table
    out['pte_addr'] = table + pti * 4
    pte = machine['tables'][table][pti]
    out['pte'] = pte
    if pte & V:
        out['frame'] = pte & 0xFFFFF000
        out['pa'] = out['frame'] | off
    return out


def runs(entries):
    """A table's valid entries as [first index, count, first frame, flags]: consecutive frames, same flags."""
    out = []
    for i, e in enumerate(entries):
        if not e & V:
            continue
        frame, flags = e & 0xFFFFF000, e & 0xFFF
        last = out[-1] if out else None
        if last and last[0] + last[1] == i and last[2] + last[1] * PAGE == frame and last[3] == flags:
            last[1] += 1
        else:
            out.append([i, 1, frame, flags])
    return out


def program_of(machine, pd, programs, c):
    """Which program a directory holds: its text at 0x40000000 against each program's image."""
    w = walk(machine, pd, 0x40000000)
    page = bytes.fromhex(machine['user_pages'].get(w.get('frame'), '')) if w.get('frame') is not None else b''
    scores = {n: p.matches(0x40000000, page) for n, p in programs.items() if n != 'kernel'}
    best = max(scores.values(), default=0)
    names = sorted(n for n, s in scores.items() if s and s == best)
    return '/'.join(names) if names else None


def regions(words, c):
    """A directory's valid entries in runs of what they map: [first index, count, kind, U]."""
    kinds = []
    for i, e in enumerate(words):
        if not e & V:
            continue
        va = i << 22
        if e & U:
            kind = 'text' if 0x40000000 <= va < c['USER_HEAP_BASE'] else 'heap' if va < 0x7F000000 else 'stack'
        elif va < c['KERNEL_RAM_SIZE']:
            kind = 'kernel'
        elif va < c['POOL_END']:
            kind = 'pool'
        elif va < c['KERNEL_STACK_BASE'] + c['KERNEL_STACK_SIZE']:
            kind = 'kstack'
        elif c['MMIO_BASE'] <= va < c['MMIO_BASE'] + 0x400000:
            kind = 'mmio'
        elif c['VRAM_BASE'] <= va < c['VRAM_BASE'] + c['VRAM_SIZE']:
            kind = 'vram'
        else:
            kind = 'other'
        last = kinds[-1] if kinds else None
        if last and last[0] + last[1] == i and last[2] == kind:
            last[1] += 1
        else:
            kinds.append([i, 1, kind, 1 if e & U else 0])
    return kinds


def analyse(machine, meta, raw, programs, c):
    import record_films  # noqa: E402  the whole map's reader of the same kind of run
    editor_img = programs['editor'].images[0]
    esyms, eranges = symbol_map(editor_img)
    wait = esyms['sys_wait_notification']
    resume = wait + 8          # movi r1, 11; syscall; here: the instruction after the syscall
    procs = machine['procs']
    for p in procs:
        p['program'] = program_of(machine, p['pdbr'], programs, c)
    by_name = {p['program']: p for p in procs}
    for need in ('editor', 'terminal', 'sh'):
        if need not in by_name:
            raise SystemExit(f'no process runs {need}: {[p["program"] for p in procs]}')
    ed = by_name['editor']
    # the Editor's walk, word by word, and the word it ends on: the instruction in the Editor's image
    w = walk(machine, ed['pdbr'], resume)
    page = bytes.fromhex(machine['user_pages'][w['frame']])
    w['word'] = int.from_bytes(page[w['off']:w['off'] + 4], 'big')
    hdr = mbin_header(editor_img)
    image = editor_img.read_bytes()
    at_image = hdr['text_offset'] + (resume - (hdr['entry'] & ~0xFFF))
    w['image_word'] = int.from_bytes(image[at_image:at_image + 4], 'big')
    if w['word'] != w['image_word']:
        raise SystemExit(f'the word at {w["pa"]:#x} is {w["word"]:#010x}, the Editor\'s image has {w["image_word"]:#010x} there')
    w['around'] = [int.from_bytes(page[o:o + 4], 'big') for o in range(w['off'] - 8, w['off'] + 8, 4)]
    w['symbol'] = 'sys_wait_notification'
    w['symbol_at'] = wait
    # the same address in the other processes
    others = []
    for name in ('terminal', 'sh'):
        p = by_name[name]
        o = walk(machine, p['pdbr'], resume)
        o['program'] = name
        if o.get('frame') is not None:
            pg = bytes.fromhex(machine['user_pages'][o['frame']])
            o['word'] = int.from_bytes(pg[o['off']:o['off'] + 4], 'big')
        _, rng = symbol_map(programs[name].images[0])
        o['ranges'] = rng
        others.append(o)
    # every directory: the kernel's entries are the same words in all of them
    shared = machine['dirs'][machine['shared_pd']]
    kernel_entries = [i for i, e in enumerate(shared) if e & V]
    # no process maps a directory or a table of its own (or anyone's) as a page it can reach
    tables_and_dirs = set(machine['tables']) | set(machine['dirs'])
    for p in procs:
        for i, e in enumerate(machine['dirs'][p['pdbr']]):
            if e & V and e & U:
                for pte in machine['tables'][e & 0xFFFFF000]:
                    if pte & V and pte & U and (pte & 0xFFFFF000) in tables_and_dirs:
                        raise SystemExit(f'pid {p["pid"]} maps the table or directory {pte & 0xFFFFF000:#x} for user access')
    if machine['dirs'][machine['pool']['first']] != shared:
        raise SystemExit(f'the pool\'s first frame {machine["pool"]["first"]:#x} is not the boot directory: the boot order changed')
    same = all(machine['dirs'][p['pdbr']][i] == shared[i] for p in procs for i in kernel_entries)
    if not same:
        raise SystemExit('a process directory does not hold the kernel\'s entries as they are')
    spaces = []
    for p in procs:
        words = machine['dirs'][p['pdbr']]
        own = {i: runs(machine['tables'][e & 0xFFFFF000]) for i, e in enumerate(words) if e & V and e & U}
        pages = sum(r[1] for t in own.values() for r in t)
        spaces.append({'pid': p['pid'], 'slot': p['slot'], 'program': p['program'], 'pdbr': p['pdbr'], 'heap_break': p['heap_break'],
                       'parent': p['parent'], 'dir': regions(words, c), 'own': {str(i): words[i] for i in own},
                       'tables': {str(i): t for i, t in own.items()}, 'pages': pages, 'header': mbin_header(programs[p['program']].images[0])})
    # the kernel's identity tables: the first entry of each kind, and the whole first 16 MB
    k = {}
    for kind_run in regions(shared, c):
        first = kind_run[0]
        t = machine['tables'][shared[first] & 0xFFFFF000]
        k[kind_run[2]] = {'pdi': first, 'count': kind_run[1], 'pde': shared[first], 'pte0': t[0], 'table': shared[first] & 0xFFFFF000}
    pool = machine['pool']
    # the pool's frames that lie under KERNEL_RAM_SIZE, mapped RWX by the kernel's first tables
    rwx_end = c['KERNEL_RAM_SIZE']
    low = [pool['first'], min(pool['next'], rwx_end)]
    # how the kernel's own table maps a few frames: the Editor's directory, its text page (both in the pool)
    def kernel_view(pa):
        kw = walk(machine, machine['shared_pd'], pa)
        return {'pa': pa, 'pde': kw['pde'], 'pte': kw.get('pte'), 'table': kw.get('table'), 'pdi': kw['pdi'], 'pti': kw['pti']}
    alias = [kernel_view(ed['pdbr']), kernel_view(w['frame']), kernel_view(w['table'])]
    hi = next((f for f in range(max(pool['first'], rwx_end), pool['next'], PAGE)), None)
    if hi is not None:
        alias.append(kernel_view(hi))
    # every frame handed out, by what it holds now: directories, tables, user pages, the rest
    kinds = {}
    for pd in machine['dirs']:
        kinds[pd] = 'dir'
    for t in machine['tables']:
        if pool['first'] <= t < pool['next']:
            kinds.setdefault(t, 'ktable' if any(machine['dirs'][machine['shared_pd']][i] & 0xFFFFF000 == t for i in kernel_entries) else 'table')
    owner = {}
    for p in procs:
        for i, e in enumerate(machine['dirs'][p['pdbr']]):
            if e & V and e & U:
                for j, pte in enumerate(machine['tables'][e & 0xFFFFF000]):
                    if pte & V and pte & U:
                        f = pte & 0xFFFFF000
                        va = (i << 22) | (j << 12)
                        kinds[f] = 'text' if pte & X else ('stack' if va >= 0x7F000000 else 'data')
                        owner[f] = p['pid']
    frames = []
    for fr in range(pool['first'], pool['next'], PAGE):
        frames.append([kinds.get(fr, 'other'), owner.get(fr, 0)])
    # the trace: the same interrupt as films.json's, in this run, and the PDBR the Editor ran under after it
    run = None
    if raw is not None:
        rec, events = record_films.record(raw, {'typed': 'x', 'title': meta['title'], 'window': meta['window']}, programs)
        tick = rec['tick']
        sw = tick['at'] + tick['switch']
        first_ed = next(e for e in events if e['i'] >= sw and e['p'] == 'editor')
        space = next(e for e in raw['events'] if e['retired'] - raw['started']['retired'] >= sw and e['space'] and e['thread'] == tick['to'])
        run = {'tick': {k: tick[k] for k in ('at', 'from', 'to', 'switch', 'iret', 'resumes')},
               'editor_space': space['space'], 'first_editor_event': {k: first_ed.get(k) for k in ('i', 'k', 'f')},
               'threads': rec['threads'], 'end': rec['end'], 'events': len(events)}
        films = from_films()
        if any(tick[k] != films[k] for k in ('at', 'from', 'to', 'switch')) or tick['iret'] != films['irq_resume']:
            raise SystemExit(f'this run\'s interrupt ({tick["at"]:,}, switch {tick["switch"]}, iret {tick["iret"]}) is not films.json\'s '
                             f'({films["at"]:,}, switch {films["switch"]}, iret {films["irq_resume"]}): run again')
        if space['space'] & ~0xFFF != ed['pdbr']:
            raise SystemExit(f'the Editor ran under {space["space"]:#x} after the switch, its process says {ed["pdbr"]:#x}')
    # the Editor's thread and its saved frame at the end of the run: parked in the same syscall stub
    tcb = next((t for t in machine['threads'] if t['owner_user'] and t['owner_pid'] == ed['pid']), None)
    frame = None
    if tcb and tcb.get('frame'):
        fr = dict(zip(FRAME, tcb['frame']))
        if tcb['kstack_bytes'] != c['KSTACK_BYTES'] or tcb['ustack_base'] != c['USER_STACK_BASE']:
            raise SystemExit(f'the Editor\'s thread does not read as a Thread: {tcb}; update THREAD_FIELDS')
        frame = {'sp': tcb['saved_kernel_sp'], 'words': tcb['frame'], 'pc': fr['PC'], 'sr': fr['SR'], 'r6': fr['r6'], 'r2': fr['r2'],
                 'kstack': [tcb['kstack_base'], tcb['kstack_bytes']], 'user_sp': tcb['saved_user_sp'], 'slot': tcb['slot']}
        s = walk(machine, ed['pdbr'], fr['r6'] & ~3)
        frame['store'] = {k: s.get(k) for k in ('va', 'pdi', 'pti', 'off', 'pde_addr', 'pde', 'table', 'pte_addr', 'pte', 'frame', 'pa')}
    loader = [l[l.index('loader:'):].strip() for l in meta['log'] if 'loader: loading MBIN' in l]
    paging = [l[l.index('mmu:'):].strip() for l in meta['log'] if 'mmu: paging' in l]
    return {
        'walk': w, 'others': others, 'spaces': spaces, 'kernel': k, 'kernel_entries': len(kernel_entries),
        'shared_pd': machine['shared_pd'], 'boot_pd': machine['pool']['first'],
        'pool': {**pool, 'end': c['POOL_END'], 'rwx': low, 'frames': frames},
        'heap': [machine['heap_base'], machine['heap_base'] + c['HEAP_SIZE']], 'image': meta['kernel_ranges'],
        'alias': alias, 'run': run, 'frame': frame, 'log': {'loader': loader, 'paging': paging},
        'editor_map': {'wait_for': esyms.get('wait_for'), 'sys_wait_notification': wait, 'text': eranges.get('text'), 'data': eranges.get('data')},
    }


def from_films():
    """The interrupt chapter 4・5 follows, from the whole map's run: where PDBR was written and where the Editor began."""
    films = json.loads((WHOLE / 'data' / 'films.json').read_text(encoding='utf-8'))
    t = films['tick']
    calls = t['calls']
    get = next(cc for cc in calls if cc[0] == 'process.get_pdbr')
    write = next(cc for cc in calls if cc[0] == 'mem.write_word' and cc[2] > get[3])
    resume = next(cc for cc in calls if cc[0] == 'irq_resume')
    return {'at': t['at'], 'from': t['from'], 'to': t['to'], 'switch': t['switch'], 'get_pdbr': [get[2], get[3]],
            'pdbr_write': [write[2], write[3]], 'irq_resume': resume[2], 'resumes': t['resumes'],
            'date': films['date'], 'sources': films['sources'], 'title_text': films['title_text'], 'end': films['end'],
            'threads': films['threads']}


def probe(build):
    """peek.py's program at each of PROBES: what the Terminal and the kernel said, and the word it read when it read one."""
    import peek  # noqa: E402
    out = []
    for addr in PROBES:
        seen = peek.run(addr, build)
        image = (peek.WORK / 'peek.mbin').read_bytes()
        hdr = mbin_header(peek.WORK / 'peek.mbin')
        base = hdr['entry'] & ~0xFFF
        data = base + ((hdr['text_size'] + PAGE - 1) & ~(PAGE - 1))   # loader.spawn_from_buffer's data_vaddr
        if 0 <= addr - base < hdr['text_size']:
            at = hdr['text_offset'] + (addr - base)
            seen['word'] = int.from_bytes(image[at:at + 4], 'big')
        elif 0 <= addr - data < hdr['data_size']:
            at = hdr['data_offset'] + (addr - data)
            seen['word'] = int.from_bytes(image[at:at + 4], 'big')
        seen['source'] = (peek.WORK / 'peek.unsafe.mln').read_text(encoding='utf-8')
        seen['report'] = peek.report(seen)
        print(f'peek {addr:#010x}: {seen["terminal"]} {seen["kernel"]}')
        out.append(seen)
    return out


def walk_lines(machine, programs, c, va):
    """What --walk prints for va: a line per process."""
    out = []
    for p in machine['procs']:
        name = program_of(machine, p['pdbr'], programs, c)
        w = walk(machine, p['pdbr'], va)
        line = f'pid {p["pid"]} {name or "?":9} PDBR {p["pdbr"]:#010x}  [{w["pdi"]}] {w["pde"]:#010x}'
        if 'pte' in w:
            line += f'  [{w["pti"]}] {w["pte"]:#010x}'
        if 'pa' in w:
            fl = w['pte']
            line += f'  -> {w["pa"]:#010x} ' + ''.join(ch if fl & bit else '-' for ch, bit in (('V', V), ('W', W), ('X', X), ('U', U), ('A', A), ('D', D)))
            page = machine['user_pages'].get(w['frame'])
            if page:
                line += f'  {int(page[w["off"] * 2:w["off"] * 2 + 8], 16):#010x}'
        else:
            line += '  -> no page (a page fault)'
        out.append(line)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--build', type=Path, default=ROOT / 'build')
    ap.add_argument('--myemu', type=Path, default=MYEMU)
    ap.add_argument('--keep', type=Path, help='keep the raw run (trace.json, meta.json, machine.json) here')
    ap.add_argument('--raw', type=Path, help='only re-read a run kept with --keep')
    ap.add_argument('--walk', type=lambda s: int(s, 0), help='boot, then print the walk of this address in each process')
    args = ap.parse_args()
    repos = pins()
    args.facts = c = facts(repos)
    SANDBOX.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='run-', dir=SANDBOX) as tmp:
        if args.raw:
            run = args.raw
            programs = trace.load_programs(args.build)
            build = trace.build_info(args.build, programs)
            machine = json.loads((run / 'machine.json').read_text(encoding='utf-8'))
        else:
            run = trace.copy_build(args.build, Path(tmp))
            programs = trace.load_programs(run)
            build = trace.build_info(run, programs)
            machine, _ = drive(run, programs, args, desktop=args.walk is not None)
        machine['dirs'] = {int(k): v for k, v in machine['dirs'].items()}
        machine['tables'] = {int(k): v for k, v in machine['tables'].items()}
        machine['user_pages'] = {int(k): v for k, v in machine['user_pages'].items()}
        if args.walk is not None:
            print('\n'.join(walk_lines(machine, programs, c, args.walk)))
            return
        if args.keep and not args.raw:
            args.keep.mkdir(parents=True, exist_ok=True)
            for name in ('trace.json', 'meta.json', 'machine.json'):
                (args.keep / name).write_bytes((run / name).read_bytes())
        meta = json.loads((run / 'meta.json').read_text(encoding='utf-8'))
        raw = json.loads((run / 'trace.json').read_text(encoding='utf-8')) if (run / 'trace.json').exists() else None
        seen = analyse(machine, meta, raw, programs, c)
        if args.raw:
            probes = json.loads((run / 'probes.json').read_text(encoding='utf-8'))
            exercise = json.loads((run / 'exercise.json').read_text(encoding='utf-8'))
        else:
            probes = probe(args.build)
            # the walk exercise as the reader runs it: a fresh boot to the desktop, the same reads
            desk, _ = drive(trace.copy_build(args.build, Path(tmp) / 'desk'), programs, args, desktop=True)
            for key in ('dirs', 'tables', 'user_pages'):
                desk[key] = {int(k): v for k, v in desk[key].items()}
            exercise = {'split': {f'{va:#x}': f'{va >> 22} {(va >> 12) & 0x3FF} {hex(va & 0xFFF)}' for va in WALKS},
                        'walk': {f'{va:#x}': walk_lines(desk, programs, c, va) for va in WALKS}}
            for name, value in (('probes.json', probes), ('exercise.json', exercise)):
                (run / name).write_text(json.dumps(value), encoding='utf-8')
                if args.keep:
                    (args.keep / name).write_text(json.dumps(value), encoding='utf-8')
    out = {
        'title': 'メモリ：読むコードと、たどるページ表',
        'sources': sources(repos, '', KER, OS_, EMU, STD),
        'code': cut(EXCERPTS, repos),
        'facts': c,
        'films': from_films(),
        'recorded': {'date': meta['date'], 'sources': build['sources'], 'seconds': meta['seconds'], 'title': meta['title'],
                     'reads': machine.get('reads')},
        **seen,
        'probes': probes,
        'exercise': exercise,
    }
    OUT.mkdir(exist_ok=True)
    (OUT / 'chapter.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    w = out['walk']
    print(f"wrote {OUT / 'chapter.json'} ({(OUT / 'chapter.json').stat().st_size:,} bytes): {len(out['code'])} excerpts; "
          f"{w['va']:#x} in the Editor: PDBR {w['pdbr']:#x} -> [{w['pdi']}] {w['pde']:#x} -> [{w['pti']}] {w['pte']:#x} -> {w['pa']:#x} = {w['word']:#010x}")


if __name__ == '__main__':
    main()
