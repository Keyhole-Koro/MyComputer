"""Records how each process's virtual addresses become physical ones, for the memory page (page.html).

Runs the built system to its desktop (the Editor and the Terminal), opens the Task Manager, and then reads,
with myemu's `memory.read` (physical RAM; the guest does not run while it is read, so every read sees one
moment), the kernel's process table (process.g_procs), the frame pool (frames.g_first, g_next, g_free), the
kernel's shared page directory (mmu.g_shared_pd), each process's page directory, every page table those
point at, and the pages each process has of its own.

data/spaces.json: the kernel's constants for the regions (read from the MyKernel sources), the frame pool,
each directory's valid entries (index, entry word), each table's valid entries as runs of consecutive
frames with the same flags, each process (pid, parent, program, PDBR, heap break, its segments from the
program's header), the names of the functions and data in each program's map and the kernel's, and where
each user page's bytes are in pages.txt.

data/pages.txt: the bytes of every page a process has of its own (user pages), and of the kernel's pages
the variables above are in, one after another, gzip, then base64.

Takes about a minute: some 40 s for the system to boot and open the Task Manager, then 50 reads.
"""
from __future__ import annotations

import argparse
import base64
import datetime
import gzip
import json
import re
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
from myprofiler import trace  # noqa: E402
from mydomtester import MyOS, MyOSError, expect  # noqa: E402
from apps_e2e_test import launch_app  # noqa: E402

KERNEL = ROOT / 'system' / 'MyKernel' / 'src'
PAGE = 4096
READ_MAX = 64 * 1024        # what one memory.read answers at most
V, U = 0x01, 0x08          # PTE_VALID, PTE_USER (mmu.unsafe.mln)
# Option<Process> in g_procs, a word each: the Option's tag, then Process (process.mln) as the compiler lays
# it out: pid; parent (tag, pid); state (tag, then two words for each of Exiting, Zombie and Released);
# pdbr; heap_break; user_stack_slots; live_threads; retained_threads; cpu_time.
PROC_WORDS = 17
PROC_FIELDS = {'some': 0, 'pid': 1, 'has_parent': 2, 'parent': 3, 'state': 4, 'pdbr': 11, 'heap_break': 12,
               'stack_slots': 13, 'live_threads': 14, 'retained_threads': 15, 'cpu_time': 16}
STATES = ['Loading', 'Alive', 'Exiting', 'Zombie', 'Released']


def constants(path, names):
    """`i32 NAME = 0x...;` (or `const i32`, `export const i32`) from a MyLang source."""
    text = path.read_text(encoding='utf-8')
    out = {}
    for name in names:
        m = re.search(r'\bi32\s+' + name + r'\s*=\s*(0x[0-9A-Fa-f]+|\d+)\s*;', text)
        if not m:
            raise SystemExit(f'{path.relative_to(ROOT)}: no constant {name}')
        out[name] = int(m.group(1), 0)
    return out


def kernel_constants():
    c = {}
    c.update(constants(KERNEL / 'mm' / 'mmu.unsafe.mln', ['PAGE_SIZE', 'KERNEL_RAM_BASE', 'KERNEL_RAM_SIZE', 'KERNEL_STACK_BASE',
                                                           'KERNEL_STACK_SIZE', 'MMIO_BASE', 'MMIO_SIZE', 'VRAM_BASE', 'VRAM_SIZE',
                                                           'MMU_PDBR_ADDR']))
    c.update(constants(KERNEL / 'mm' / 'frames.unsafe.mln', ['POOL_END']))
    c.update(constants(KERNEL / 'kernel' / 'loader.unsafe.mln', ['USER_STACK_BASE', 'USER_HEAP_BASE', 'USER_STACK_PAGES']))
    c.update(constants(KERNEL / 'kernel' / 'thread.unsafe.mln', ['USER_STACK_TOP', 'USER_STACK_SLOT_BYTES', 'USER_STACK_REGION_BASE']))
    c.update(constants(KERNEL / 'kernel' / 'kernel_config.mln', ['MAX_PROCS', 'HEAP_SIZE']))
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


def names_of(program, image):
    """[address, name] for each function (by its source name) and each piece of data in an image, in order."""
    symbols, ranges = symbol_map(image)
    out = {}
    for pc, f in program.functions.items():
        out[pc] = f.name
    data = ranges.get('data')
    for symbol, address in symbols.items():
        if data and data[0] <= address < data[1] and address not in out:
            name, _, tag = symbol.partition(trace.PRIVATE_MARK)
            module = tag.rstrip(']').split(':')[0]
            out[address] = f'{name}（{module}）' if module else name
    return sorted([a, n] for a, n in out.items()), ranges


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
        """Reads the frames not read yet, the consecutive ones together."""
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

    def page(self, frame):
        self.fetch([frame])
        return self.pages[frame]

    def words(self, frame):
        p = self.page(frame)
        return [int.from_bytes(p[i:i + 4], 'big') for i in range(0, PAGE, 4)]

    def word(self, address):
        return int.from_bytes(self.read(address, 4), 'big')


def runs(entries):
    """A table's valid entries as [first index, count, first frame, flags]: consecutive frames, same flags."""
    out = []
    for i, e in enumerate(entries):
        if not e & V:
            continue
        frame, flags = e & ~0xFFF & 0xFFFFFFFF, e & 0xFFF
        last = out[-1] if out else None
        if last and last[0] + last[1] == i and last[2] + last[1] * PAGE == frame and last[3] == flags:
            last[1] += 1
        else:
            out.append([i, 1, frame, flags])
    return out


def mbin_segments(image, c):
    """Where the loader puts a program (loader.spawn_from_buffer): text, data, bss, from its header."""
    head = image.read_bytes()[:32]
    word = lambda at: int.from_bytes(head[at:at + 4], 'big')  # noqa: E731
    entry, text_size, data_size, bss_size = word(8), word(16), word(24), word(28)
    up = lambda n: (n + PAGE - 1) & ~(PAGE - 1)  # noqa: E731
    base = entry & ~0xFFF
    data = base + up(text_size)
    bss = data + up(data_size)
    return {'entry': entry, 'text': [base, base + text_size], 'data': [data, data + data_size],
            'bss': [bss, bss + bss_size], 'heap_base': max(c['USER_HEAP_BASE'], data + up(data_size + bss_size))}


def record(args):
    c = kernel_constants()
    with tempfile.TemporaryDirectory(prefix='atlas-memory-') as temporary:
        run = trace.copy_build(args.build, Path(temporary))
        programs = trace.load_programs(run)
        ksyms, kranges = symbol_map(run / 'kernel_linked.mbin')
        at = {
            'procs': kernel_symbol(ksyms, 'g_procs', 'process'),
            'shared_pd': kernel_symbol(ksyms, 'g_shared_pd', 'mmu'),
            'first': kernel_symbol(ksyms, 'g_first', 'frames'),
            'next': kernel_symbol(ksyms, 'g_next', 'frames'),
            'free': kernel_symbol(ksyms, 'g_free', 'frames'),
            'free_count': kernel_symbol(ksyms, 'g_free_count', 'frames'),
            'heap_base': kernel_symbol(ksyms, 'g_heap_base', 'heap'),
        }
        after = min(a for a in ksyms.values() if a > at['procs'])
        if after - at['procs'] != c['MAX_PROCS'] * PROC_WORDS * 4:
            raise SystemExit(f'g_procs is {after - at["procs"]} bytes, not {c["MAX_PROCS"]} entries of {PROC_WORDS} words: '
                             'the layout of Process changed; update PROC_FIELDS')
        started = time.monotonic()
        with MyOS.launch(run / 'firmware_linked.mbin', disk=run / 'disk.img', myemu_path=args.myemu) as os:
            try:   # before the 40 s of desktop: a myemu without memory.read fails here, not at the end
                os._request('memory.read', {'address': at['procs'], 'length': 4})
            except MyOSError as error:
                raise SystemExit(f'{args.myemu} cannot read memory ({error}); rebuild runtime/MyEmulator '
                                 '(cargo build --release) or pass --myemu') from error
            expect(os.get_by_role('window', name='Editor')).to_be_visible()
            expect(os.get_by_role('window', name='Terminal')).to_be_visible()
            launch_app(os, 'Task Manager')
            expect(os.get_by_role('window', name='Task Manager')).to_be_visible()
            for _ in range(30):   # let it take a few readings
                os._request('screen.next_frame', {}, timeout=60)
            windows = [n.get('name') for n in os._request('dom.snapshot', {})['nodes'] if n.get('role') == 'window']
            booted = time.monotonic() - started
            # From here on only memory.read: the guest stands still, so all of it is one moment.
            mem = Memory(os)
            shared_pd = mem.word(at['shared_pd'])
            pool = {k: mem.word(at[k]) for k in ('first', 'next', 'free', 'free_count', 'heap_base')}
            free_list, f = [], pool['free']
            while f and len(free_list) <= pool['free_count']:
                free_list.append(f)
                f = mem.word(f)
            table = mem.read(at['procs'], c['MAX_PROCS'] * PROC_WORDS * 4)
            procs = []
            for slot in range(c['MAX_PROCS']):
                w = [int.from_bytes(table[(slot * PROC_WORDS + i) * 4:(slot * PROC_WORDS + i) * 4 + 4], 'big') for i in range(PROC_WORDS)]
                if not w[PROC_FIELDS['some']]:
                    continue
                p = {k: w[i] for k, i in PROC_FIELDS.items() if k != 'some'}
                p['slot'] = slot
                p['parent'] = p['parent'] if p.pop('has_parent') else None
                p['state'] = STATES[p['state']] if p['state'] < len(STATES) else p['state']
                if p['pid'] & 31 != slot + 1:   # a pid is generation << 5 | slot + 1 (process.mln)
                    raise SystemExit(f'g_procs slot {slot} holds pid {p["pid"]}: the layout of Process changed; update PROC_FIELDS')
                procs.append(p)
            # The pages of RAM those variables are in, for the page to show their bytes.
            kernel_pages = sorted({a & ~0xFFF for a in at.values()} | {(at['procs'] + len(table) - 1) & ~0xFFF})
            mem.fetch(kernel_pages)

            # The directories: the kernel's shared one, the one booting made (the pool's first frame,
            # main.enable_kernel_paging), and each process's.
            boot_pd = pool['first']
            wanted = [shared_pd, boot_pd] + [p['pdbr'] for p in procs if p['pdbr']]
            mem.fetch(wanted)
            dirs = {pd: [[i, e] for i, e in enumerate(mem.words(pd)) if e & V] for pd in dict.fromkeys(wanted)}
            if dirs[boot_pd] != dirs[shared_pd]:
                del dirs[boot_pd]   # not a copy of the kernel's: not the boot directory
                boot_pd = None
            for p in procs:
                if p['pdbr'] and not all(e in dirs[p['pdbr']] for e in dirs[shared_pd]):
                    raise SystemExit(f'pid {p["pid"]}: {p["pdbr"]:#x} does not hold the kernel\'s entries; is it a page directory?')
            tables = {e & 0xFFFFF000: None for entries in dirs.values() for _, e in entries}
            mem.fetch(tables)
            tables = {t: mem.words(t) for t in tables}
            user_frames = sorted({e & 0xFFFFF000 for entries in dirs.values() for _, pde in entries if pde & U
                                  for e in tables[pde & 0xFFFFF000] if e & V and e & U})
            mem.fetch(user_frames)
            print(f'{mem.requests} reads of memory, {len(mem.pages)} pages, after {booted:.0f} s of running; windows: {", ".join(map(str, windows))}')

        # Which program each process runs: its first text page against each program's text.
        for p in procs:
            entries = dict(map(tuple, dirs.get(p['pdbr'], [])))
            scores = {}
            for name, program in programs.items():
                if name == 'kernel':
                    continue
                base = mbin_segments(program.images[0], c)['text'][0]
                pde = entries.get(base >> 22)
                pte = tables[pde & 0xFFFFF000][(base >> 12) & 0x3FF] if pde else 0
                if pte & V:
                    scores[name] = program.matches(base, mem.pages.get(pte & 0xFFFFF000, b''))
            best = max(scores.values(), default=0)
            names = sorted(n for n, s in scores.items() if s and s == best)
            p['program'] = '/'.join(names) if names else None
            if p['program'] in programs:
                p['segments'] = mbin_segments(programs[p['program']].images[0], c)

        symbols = {'kernel': names_of(programs['kernel'], run / 'kernel_linked.mbin')[0]}
        for p in procs:
            name = p.get('program')
            if name in programs and name not in symbols:
                symbols[name] = names_of(programs[name], programs[name].images[0])[0]
        sources = trace.build_info(run, programs)['sources']

    blob = bytearray()
    pages = {}
    for frame in [*kernel_pages, *user_frames]:
        pages[frame] = len(blob) // PAGE
        blob += mem.pages[frame]
    return {
        'title': 'デスクトップのプロセスごとのページ表', 'date': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
        'sources': sources,
        'recorded': {'windows': windows, 'seconds': round(booted), 'reads': mem.requests},
        'constants': c,
        'kernel': {'text': kranges.get('text'), 'data': kranges.get('data'),
                   'heap': [pool['heap_base'], pool['heap_base'] + c['HEAP_SIZE']],
                   'shared_pd': shared_pd, 'boot_pd': boot_pd,
                   'procs': [at['procs'], c['MAX_PROCS'] * PROC_WORDS * 4],
                   'layout': {'words': PROC_WORDS, 'fields': PROC_FIELDS}},
        'pool': {'first': pool['first'], 'next': pool['next'], 'end': c['POOL_END'], 'free': free_list},
        'variables': at,
        'directories': {str(pd): entries for pd, entries in dirs.items()},
        'tables': {str(t): runs(words) for t, words in tables.items()},
        'processes': procs,
        'pages': {str(f): i for f, i in pages.items()},
        'symbols': symbols,
    }, bytes(blob)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--build', type=Path, default=ROOT / 'build')
    parser.add_argument('--myemu', type=Path, default=trace.DEFAULT_MYEMU)
    args = parser.parse_args()
    started = time.monotonic()
    spaces, blob = record(args)
    out = HERE / 'data'
    out.mkdir(parents=True, exist_ok=True)
    (out / 'spaces.json').write_text(json.dumps(spaces, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    packed = base64.b64encode(gzip.compress(blob, 9, mtime=0)).decode('ascii')
    (out / 'pages.txt').write_text(packed + '\n', encoding='ascii')
    print(f'wrote {out / "spaces.json"} ({len(spaces["processes"])} processes, {len(spaces["tables"])} page tables) '
          f'and pages.txt ({len(blob) // PAGE} pages, {len(packed):,} bytes) in {time.monotonic() - started:.0f} s')


if __name__ == '__main__':
    main()
