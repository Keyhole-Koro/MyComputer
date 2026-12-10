"""Records what the chapter 「ファイル」 shows: the code it reads, the disk it reads, and the run it follows.

The code is cut from the commits the root pins (git show, not the working tree), by what the lines say, with
_course/excerpts.py, so the excerpts follow the code when it moves; a marker that no longer matches stops this.

The disk is the build's (build/disk.img), read a block at a time and never written: the superblock, the 32-byte
records of block 1, the bitmap of block 2, each file's chain of blocks.

The run boots the build's images on a copy of that disk (under build/course-sandbox/learn-files/), as the whole map's
record_films.py does, with the emulator logging every call and interrupt. It types `cat readme.txt` into the
Terminal and records from the Enter key until cat has ended: sh starts /bin/cat (the OS reads it from the disk) and
cat reads readme.txt in 127-byte pieces. Then, with the guest standing still, it reads the file system's buffers and
its table of descriptors with myemu's memory.read. Second, the Editor saves `x` as memo.txt (File > Save As), recorded
the same way from the Enter key of the Save As dialog, and the copy of the disk is compared with the build's, block by
block. The log has no arguments: which block each SSD command moved is read from the function that gave it (the code)
and the disk, and checked against the run where the run can say (the count of commands, the bytes left in the buffer).

    python3 docs/atlas/pages/learn-files/record.py              # about a minute: runs the system once
    python3 docs/atlas/pages/learn-files/record.py --keep DIR   # and keep the raw run (traces, memory, the disk copy) in DIR
    python3 docs/atlas/pages/learn-files/record.py --raw DIR    # only re-read a kept run
"""
from __future__ import annotations

import argparse
import datetime
import json
import re
import shutil
import struct
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / 'data'
SANDBOX = ROOT / 'build' / 'course-sandbox' / 'learn-files'
sys.path.insert(0, str(HERE.parent / '_course'))
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
sys.path.insert(0, str(HERE.parent / 'whole'))
sys.dont_write_bytecode = True
from excerpts import cut, pins, show, sources  # noqa: E402
from myprofiler import session, trace  # noqa: E402

MYEMU = ROOT / 'runtime' / 'MyEmulator' / 'target' / 'release' / 'myemu'
COMMAND = 'cat readme.txt'
SAVED, TYPED = 'memo.txt', 'x'
LIMIT = 4_000_000          # events the emulator keeps at most
PROC_WORDS = 17            # Option<Process> in g_procs, a word each (see learn-memory/record.py)
FD_WORDS = 9               # OpenFile: tag, Serial's flags, File's entry_idx offset first_block file_size flags owner(tag, pid)

EMU, KER, OS_, STD = 'runtime/MyEmulator', 'system/MyKernel', 'system/MyOS', 'toolchain/MyStdLib'
FS = 'src/fs/fs.unsafe.mln'
EXCERPTS = {
    'fs.config': (OS_, 'src/fs/fs_config.mln', [('lines', 'export const i32 BLOCK_SIZE', 'export const i32 DATA_START')], 'mln'),
    'fs.layout': (OS_, FS, [('lines', '// Disk Layout:', '//   Block 3..16383')], 'mln'),
    'fs.init': (OS_, FS, [('lines', '    // Auto-format if superblock magic is missing', '    g_enabled = true;')], 'mln'),
    'mkfs.write': ('', 'tools/mkfs.py', [('lines', 'def write(self, path: Path) -> None:', 'struct.pack_into(">III", sb, 0, MAGIC, VERSION, MAX_FILES)'),
                                         ('lines', '        bitmap = bytearray(BLOCK_SIZE)', 'f.write(buf)')], 'py'),
    'mkfs.table': ('', 'tools/mkfs.py', [('lines', '        table = bytearray(BLOCK_SIZE)', 'struct.pack_into(">IIII", table, off + NAME_MAX, first, size, flags, parent_code)')], 'py'),
    'mkfs.bitmap': ('', 'tools/mkfs.py', [('lines', 'KERNEL_BLOCK = 16000', 'KERNEL_BLOCK = 16000'), ('lines', '    def mark(self, block: int) -> None:', 'self.bitmap[block >> 3] |= 1 << (block & 7)'),
                                          ('lines', '        n = (len(data) + BLOCK_SIZE - 1) // BLOCK_SIZE', 'self.mark(KERNEL_BLOCK + i)')], 'py'),
    'mkfs.add': ('', 'tools/mkfs.py', [('lines', '        chunks = [data[i : i + PAYLOAD]', '        self.entries.append((name, blocks[0], len(data), flags, parent_code))')], 'py'),
    'fs.dirs': (OS_, FS, [('lines', "// An entry's `flags` bit 0 marks a directory;", 'export const i32 FLAG_DIR = 1;')], 'mln'),
    'console.open_exec': (OS_, 'src/proc/console.unsafe.mln', [('fn', 'Result<i32, SpawnError> open_executable(str path)')], 'mln'),
    'fs.split_path': (OS_, FS, [('lines', 'Result<i32, PathError> split_path(str path, borrow Text<16> out_name) {', '        parent_code = dir + 1;')], 'mln'),
    'fs.find_entry_in': (OS_, FS, [('fn', 'Option<i32> find_entry_in(i32 parent_code, str name)')], 'mln'),
    'fs.open': (OS_, FS, [('fn', 'export Result<i32, FsError> open(str path)')], 'mln'),
    'fs.load_entry': (OS_, FS, [('fn', 'i32 entry_block(i32 idx)'), ('fn', 'Result<i32, FsError> load_entry(i32 idx)')], 'mln'),
    'console.spawn_file': (OS_, 'src/proc/console.unsafe.mln', [('lines', '    FileHandle file = FileHandle { fd: open_executable(path)? };', '    Pid pid = loader.spawn_from_buffer(parent, image.addr, size)?;')], 'mln'),
    'ssd.regs': (OS_, 'src/fs/ssd.unsafe.mln', [('lines', 'i32 SSD_CMD_ADDR', 'i32 SSD_STATUS_ADDR'), ('fn', 'export Result<_, SsdError> read_block(i32 block_num, i32 buf_addr)')], 'mln'),
    'ssd.wait': (OS_, 'src/fs/ssd.unsafe.mln', [('fn', 'Result<SsdStatus, SsdError> wait_for_completion()')], 'mln'),
    'emu.ssd_begin': (EMU, 'src/machine/ssd.rs', [('lines', '    pub fn set_block(&mut self, value: u32) {', '        self.buf_addr = value;', 1),
                                                  ('lines', '            SSD_CMD_READ | SSD_CMD_WRITE => {', '                });', 1)], 'rust'),
    'emu.wfi': (EMU, 'src/machine/cpu_exec.rs', [('nth', 2, ('lines', 'Opcode::Wfi => {', 'self.cpu.waiting_for_interrupt = true;', 2))], 'rust'),
    'emu.poll': (EMU, 'src/machine/run_loop.rs', [('lines', 'if self.execution.service_ticks == 0 || self.cpu.waiting_for_interrupt {', 'self.poll_devices();'),
                                                  ('lines', 'self.execution.service_ticks = (self.execution.service_ticks + 1) % 1000;', 'self.execution.service_ticks = (self.execution.service_ticks + 1) % 1000;')], 'rust'),
    'emu.ssd_service': (EMU, 'src/machine/ssd.rs', [('fn', 'fn read_block(&mut self, block: u32) -> Option<[u8; SSD_BLOCK_SIZE]>'),
                                                    ('lines', '    fn service(&mut self, ram: &mut super::ram::Ram) -> bool {', '        true'),
                                                    ('fn', 'pub(super) fn service_ssd(&mut self)')], 'rust'),
    'k.dispatch': (KER, 'src/kernel/irq_dispatch.unsafe.mln', [('lines', 'i32 IRQ_CAUSE_SSD    = 8;', 'i32 IRQ_CAUSE_SSD    = 8;'),
                                                               ('lines', 'export void dispatch(i32 sp) {', 'if (cause & IRQ_CAUSE_SERIAL) {'),
                                                               ('lines', '    if (cause & IRQ_CAUSE_TIMER) {', '    irq_resume(sp);')], 'mln'),
    'fs.fd': (OS_, FS, [('lines', 'export struct FileState {', '};'), ('lines', 'export enum OpenFile {', 'OpenFile g_fd_table[8];')], 'mln'),
    'fs.give': (OS_, FS, [('fn', 'export void give_to(i32 fd, Pid owner)'), ('fn', 'export bool usable_by(i32 fd, Pid caller)')], 'mln'),
    'fss.open': (OS_, 'src/fs/syscall.unsafe.mln', [('lines', '    FsOpenArgs open;', 'reply<Result<i32, FsError>>(caller, open.result_out, &r);')], 'mln'),
    'cat.main': (OS_, 'user/apps/cat.mln', [('lines', '    i32 fd = case fs.open(path) of {', '    ulib.println("");')], 'mln'),
    'std.read': (STD, 'hosted/fs.unsafe.mln', [('fn', 'export Result<FsChunk, FsError> read(i32 fd)')], 'mln'),
    'fss.read_user': (OS_, 'src/fs/syscall.unsafe.mln', [('fn', 'void read_user(Pid caller, FsReadArgs *args)')], 'mln'),
    'fs.read_words': (OS_, FS, [('lines', 'if (((buf + read_total) & 3) == 0 && (in_block & 3) == 0) {', 'in_block = in_block + words * 4;', 1)], 'mln'),
    'fs.read_head': (OS_, FS, [('lines', 'i32 remaining = f.file_size - f.offset;', 'i32 in_block = f.offset % fs_config.PAYLOAD;')], 'mln'),
    'fs.read_copy': (OS_, FS, [('lines', 'while (read_total < size) {', 'in_block = 0;', 10)], 'mln'),
    'fs.close': (OS_, FS, [('fn', 'export void close(i32 fd)')], 'mln'),
    'editor.write_to': (OS_, 'src/apps/editor.dom.mln', [('lines', '// Files are in the disk\'s root. MFS writes are append-only', '// the file and writes it again.'),
                                                         ('fn', 'bool (borrow Editor e) write_to(str path)')], 'mln'),
    'fs.make_entry': (OS_, FS, [('fn', 'Result<i32, FsError> make_entry(str path, i32 flags)')], 'mln'),
    'fs.alloc_block': (OS_, FS, [('fn', 'void zero_buf()'), ('fn', 'Option<i32> alloc_block()')], 'mln'),
    'fs.write': (OS_, FS, [('lines', 'i32 file_size = f.file_size;', 'i32 in_block = file_size % fs_config.PAYLOAD;'),
                          ('lines', 'i32 written = 0;', 'in_block++;', 1)], 'mln'),
    'fs.finish_write': (OS_, FS, [('lines', 'Result<i32, FsError> finish_write(i32 fd, i32 new_size)', 'ssd.write_block(entry_block(idx), g_buf)?;')], 'mln'),
}


# ---- the exercises: what the page tells the reader to run, run here, so the page shows what they print ----

TRY = 'build/course-sandbox/learn-files/try'
EXERCISES = {
    'ex1': r"""python3 - <<'EOF'
import struct
f = open('build/disk.img', 'rb')
B = 65536
f.seek(0 * B); print('block 0:', struct.unpack('>4sII', f.read(12)))
f.seek(1 * B); table = f.read(B)
for i in range(2048):
    name, first, size, flags, parent = struct.unpack('>16sIIII', table[i * 32:i * 32 + 32])
    if first:
        print(f'{i:2} {name.rstrip(b"\0").decode():10} first {first:2}  size {size:6}  flags {flags}  parent {parent}')
EOF""",
    'ex2': r"""python3 - <<'EOF'
f = open('build/disk.img', 'rb')
b = 8                      # /apps/editor の最初のブロック（記録の 5 行目）
while b:
    f.seek(b * 65536)
    link = int.from_bytes(f.read(4), 'big')
    print('block', b, '-> next', link)
    b = link
EOF""",
    'ex3': r"""d=""" + TRY + r"""; mkdir -p $d
python3 -c "open('$d/a.txt', 'w').write('a' * 65532); open('$d/b.txt', 'w').write('a' * 65533)"
python3 tools/mkfs.py $d/a.img --file a.txt=$d/a.txt
python3 tools/mkfs.py $d/b.img --file b.txt=$d/b.txt
python3 - $d <<'EOF'
import sys
for name in ('a.img', 'b.img'):
    f = open(f'{sys.argv[1]}/{name}', 'rb')
    f.seek(65536); rec = f.read(32)
    first, size = int.from_bytes(rec[16:20], 'big'), int.from_bytes(rec[20:24], 'big')
    f.seek(2 * 65536); bits = f.read(1)[0]
    f.seek(first * 65536); link = int.from_bytes(f.read(4), 'big')
    print(name, 'size', size, 'first', first, 'link', link, 'bitmap byte 0', f'{bits:08b}')
EOF
rm -r $d""",
}


def exercises():
    """Each exercise's command, run from the root as the page shows it, and what it printed."""
    import subprocess
    out = {}
    for key, sh in EXERCISES.items():
        r = subprocess.run(['bash', '-c', sh], cwd=ROOT, capture_output=True, text=True, timeout=300)
        if r.returncode:
            raise SystemExit(f'{key} failed ({r.returncode}): {r.stderr}')
        out[key] = {'sh': sh, 'out': r.stdout}
    # the write from the Terminal: note.py builds a program, boots the system on a copy of the disk, runs it
    sys.path.insert(0, str(HERE))
    import note  # noqa: E402
    seen = note.run()
    out['ex5'] = {'sh': 'python3 docs/atlas/pages/learn-files/note.py', 'out': '\n'.join(note.report(seen)) + '\n', 'src': seen['source'],
                  'terminal': seen.get('terminal'), 'record': seen.get('record'), 'text': seen.get('text'), 'row': seen['row'], 'blocks': seen['blocks']}
    if seen.get('text') != 'abcXY':
        raise SystemExit(f"note.txt holds {seen.get('text')!r}: the chapter says a write after seek(0) still lands at the end")
    return out


# ---- what the code says ----

def constants(text, names, where, pattern=r'\bi32\s+{}\s*=\s*(0x[0-9A-Fa-f]+|\d+)\s*;'):
    out = {}
    for name in names:
        m = re.search(pattern.format(name), text)
        if not m:
            raise SystemExit(f'{where}: no constant {name}')
        out[name] = int(m.group(1), 0)
    return out


def facts(repos):
    c = {}
    c.update(constants(show(repos, OS_, 'src/fs/fs_config.mln'),
                       ['MAGIC', 'VERSION', 'BLOCK_SIZE', 'BLOCK_COUNT', 'PAYLOAD', 'ENTRY_SIZE', 'NAME_MAX', 'ENTRIES_PER_BLOCK', 'MAX_FILES',
                        'SB_BLOCK', 'ENTRY_BLOCK', 'BITMAP_BLOCK', 'DATA_START', 'FD_MAX'], 'fs_config.mln'))
    fs = show(repos, OS_, FS)
    c.update(constants(fs, ['FLAG_DIR'], FS))
    if 'OpenFile g_fd_table[8];' not in fs or 'Text<16> name = Text<16> {};' not in fs:
        raise SystemExit(f'{FS}: the descriptor table or the name buffer changed; check FD_WORDS and the text')
    c.update({f'SSD_{k}': v for k, v in constants(show(repos, OS_, 'src/fs/ssd.unsafe.mln'), ['CMD_ADDR', 'BLOCK_ADDR', 'ADDR_ADDR', 'STATUS_ADDR'],
                                                     'ssd.unsafe.mln', r'\bi32\s+SSD_{}\s*=\s*(0x[0-9A-Fa-f]+|\d+)\s*;').items()})
    rs = show(repos, EMU, 'src/constants.rs')
    for name in ('SSD_CMD_READ', 'SSD_CMD_WRITE', 'SSD_STATUS_IDLE', 'SSD_STATUS_BUSY', 'SSD_STATUS_DONE', 'SSD_STATUS_ERROR', 'IRQ_CAUSE_SSD', 'IRQ_CAUSE_TIMER'):
        m = re.search(r'pub const ' + name + r': u32 = (0x[0-9A-Fa-f_]+|\d+)(?: << (\d+))?;', rs)
        if not m:
            raise SystemExit(f'constants.rs: no {name}')
        c['emu.' + name] = int(m.group(1).replace('_', ''), 0) << int(m.group(2) or 0)
    loop = show(repos, EMU, 'src/machine/run_loop.rs')
    m = re.search(r'service_ticks = \(self\.execution\.service_ticks \+ 1\) % (\d+);', loop)
    if not m:
        raise SystemExit('run_loop.rs: no device-poll cadence')
    c['POLL_EVERY'] = int(m.group(1))
    k = show(repos, KER, 'src/kernel/irq_dispatch.unsafe.mln')
    c.update(constants(k, ['IRQ_CAUSE_ADDR', 'IRQ_CAUSE_SSD'], 'irq_dispatch.unsafe.mln'))
    if 'cause & IRQ_CAUSE_SSD' in k:
        raise SystemExit('irq_dispatch: the kernel now handles IRQ_CAUSE_SSD; the chapter says it does not')
    fss = show(repos, OS_, 'src/fs/syscall.unsafe.mln')
    m = re.search(r'char g_io\[(\d+)\];', fss)
    c['IO_CHUNK'] = int(m.group(1))
    if f'if (want > {c["IO_CHUNK"]}) {{ want = {c["IO_CHUNK"]}; }}' not in fss:
        raise SystemExit('fs syscall: read_user no longer reads in g_io-sized pieces')
    m = re.search(r'Text<(\d+)> g_path;', fss)
    c['PATH_MAX'] = int(m.group(1))
    m = re.search(r'buffer: chunk\.text\.as_ptr\(\), size: (\d+)', show(repos, STD, 'hosted/fs.unsafe.mln'))
    c['CHUNK'] = int(m.group(1))
    mk = show(repos, '', 'tools/mkfs.py')
    c.update(constants(mk, ['KERNEL_BLOCK', 'KERNEL_BLOCKS'], 'mkfs.py', r'^{}\s*=\s*(\d+)'.replace('^', '(?m)^')))
    c['lines'] = {'mkfs': len(mk.splitlines()), 'fs': len(fs.splitlines())}
    if c['PAYLOAD'] != c['BLOCK_SIZE'] - 4 or c['ENTRIES_PER_BLOCK'] * c['ENTRY_SIZE'] != c['BLOCK_SIZE']:
        raise SystemExit('fs_config: the block no longer holds a 4-byte link and a table of records; update the chapter')
    return c


# ---- the disk ----

class Disk:
    def __init__(self, path, c):
        self.path, self.c = Path(path), c
        self.f = open(path, 'rb')

    def block(self, n):
        self.f.seek(n * self.c['BLOCK_SIZE'])
        data = self.f.read(self.c['BLOCK_SIZE'])
        return data + bytes(self.c['BLOCK_SIZE'] - len(data))

    def records(self):
        c, table = self.c, self.block(self.c['ENTRY_BLOCK'])
        out = []
        for i in range(c['MAX_FILES']):
            raw = table[i * c['ENTRY_SIZE']:(i + 1) * c['ENTRY_SIZE']]
            first, size, flags, parent = struct.unpack_from('>IIII', raw, c['NAME_MAX'])
            if first:
                out.append({'i': i, 'name': raw[:c['NAME_MAX']].split(b'\0')[0].decode('ascii'), 'first': first, 'size': size,
                            'flags': flags, 'parent': parent, 'raw': raw.hex()})
        by = {r['i']: r for r in out}
        for r in out:
            parts, at = [r['name']], r
            while at['parent']:
                at = by[at['parent'] - 1]
                parts.append(at['name'])
            r['path'] = '/'.join(reversed(parts))
            r['chain'] = self.chain(r['first'])
        return out

    def chain(self, first):
        out, n = [], first
        while n and n not in out:
            out.append(n)
            n = struct.unpack_from('>I', self.block(n), 0)[0]
        return out

    def file(self, rec):
        data = b''.join(self.block(b)[4:] for b in rec['chain'])
        return data[:rec['size']]


def read_disk(path, c, user):
    d = Disk(path, c)
    st = Path(path).stat()
    sb = d.block(c['SB_BLOCK'])
    recs = d.records()
    bm = d.block(c['BITMAP_BLOCK'])
    bits = [n for n in range(c['BLOCK_COUNT']) if bm[n >> 3] >> (n & 7) & 1]
    ranges = []
    for n in bits:
        if ranges and ranges[-1][1] == n - 1:
            ranges[-1][1] = n
        else:
            ranges.append([n, n])
    files = [r for r in recs if not r['flags'] & c['FLAG_DIR']]
    dirs = [r for r in recs if r['flags'] & c['FLAG_DIR']]
    for r in files:
        twin = user / f'{r["name"]}.mbin'
        if twin.is_file() and twin.read_bytes() != d.file(r):
            raise SystemExit(f'{r["path"]} on the disk is not build/user/{twin.name}')
    readme = next(r for r in recs if r['path'] == 'readme.txt')
    rb = d.block(readme['first'])
    kernel = [n for n in bits if n >= c['KERNEL_BLOCK']]
    out = {
        'bytes': st.st_size, 'host_bytes': st.st_blocks * 512,
        'superblock': sb[:16].hex(), 'sb_used': max(i for i, b in enumerate(sb) if b) + 1,
        'records': recs,
        'bitmap': {'ranges': ranges, 'count': len(bits), 'bytes': {str(i): bm[i] for i in range(c['BLOCK_COUNT'] // 8) if bm[i]}},
        'kernel': {'first': kernel[0], 'blocks': len(kernel)},
        'readme': {'text': d.file(readme).decode('utf-8'), 'head': rb[:16].hex(), 'zeros': sum(1 for b in rb[4 + readme['size']:] if not b)},
        'used_blocks': len([n for n in bits if n < c['KERNEL_BLOCK']]),
        'file_bytes': sum(r['size'] for r in files), 'file_blocks': sum(len(r['chain']) for r in files),
        'dir_blocks': sum(len(r['chain']) for r in dirs), 'files': len(files), 'dirs': len(dirs),
        'links': {r['path']: [struct.unpack_from('>I', d.block(b), 0)[0] for b in r['chain']] for r in recs if len(r['chain']) > 1},
    }
    d.f.close()
    return out


# ---- the run ----

def kernel_symbol(run, name, module):
    hits = []
    for line in (run / 'kernel_linked.mbin.map').read_text(encoding='utf-8').splitlines():
        a, _, s = line.partition(' ')
        if s == name or s.startswith(f'{name}{trace.PRIVATE_MARK}{module}:'):
            hits.append(int(a, 16))
    if len(hits) != 1:
        raise SystemExit(f'kernel map: {name} of {module} is at {len(hits)} places')
    return hits[0]


def drive(run, c):
    """Boots on run/disk.img, records `cat readme.txt` and the Editor's save; leaves trace-*.json, meta.json in run."""
    sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
    from mydomtester import MyOS, expect  # noqa: E402
    at = {'g_buf': kernel_symbol(run, 'g_buf', 'fs'), 'g_fd_table': kernel_symbol(run, 'g_fd_table', 'fs'),
          'g_io': kernel_symbol(run, 'g_io', 'syscall'), 'g_procs': kernel_symbol(run, 'g_procs', 'process')}
    io_next = min(a for a in symbol_addresses(run) if a > at['g_io'])
    if io_next - at['g_io'] != c['IO_CHUNK']:
        raise SystemExit(f'g_io of syscall is {io_next - at["g_io"]} bytes, not the fs syscall\'s {c["IO_CHUNK"]}: another g_io?')
    fd_next = min(a for a in symbol_addresses(run) if a > at['g_fd_table'])
    if fd_next - at['g_fd_table'] != c['FD_MAX'] * FD_WORDS * 4:
        raise SystemExit(f'g_fd_table is {fd_next - at["g_fd_table"]} bytes, not {c["FD_MAX"]} rows of {FD_WORDS} words: update FD_WORDS')

    def mem(os, addr, n):
        return bytes.fromhex(os._request('memory.read', {'address': addr, 'length': n})['hex'])

    def word(os, addr):
        return int.from_bytes(mem(os, addr, 4), 'big')

    def live(os):
        t = mem(os, at['g_procs'], 16 * PROC_WORDS * 4)
        return sum(1 for s in range(16) if int.from_bytes(t[s * PROC_WORDS * 4:s * PROC_WORDS * 4 + 4], 'big'))

    def text_of(loc, needle, timeout=15):
        end, last = time.monotonic() + timeout, ''
        while time.monotonic() < end:
            n = loc.snapshot()
            last = n.value or n.text
            if needle in last:
                return last
        raise SystemExit(f'{needle!r} never showed: {last[-300:]!r}')

    def machine(os):
        buf = word(os, at['g_buf'])
        return {'g_buf_addr': buf, 'g_buf': mem(os, buf, c['BLOCK_SIZE']).hex(), 'g_io': mem(os, at['g_io'], c['IO_CHUNK']).hex(),
                'g_fd_table': mem(os, at['g_fd_table'], c['FD_MAX'] * FD_WORDS * 4).hex(), 'live': live(os)}

    trace.thread_variable(run)
    flags = [*session.emulator_arguments(run, run / 'profile.json'), '--timer-interval', str(trace.TIMER_INTERVAL_US)]
    started = time.monotonic()
    meta = {'command': COMMAND, 'saved': SAVED, 'typed': TYPED, 'at': at}
    with MyOS.launch(run / 'firmware_linked.mbin', disk=run / 'disk.img', myemu_path=MYEMU, extra_args=flags) as os:
        term = os.get_by_test_id('terminal')
        expect(term).to_be_visible()
        text_of(term, '$ ')
        expect(os.get_by_role('window', name='Editor')).to_be_visible()
        os.raise_window('Terminal')
        term.click()
        os._type(COMMAND)
        text_of(term, f'$ {COMMAND}')
        before, logged = live(os), len(os._log)
        # from the Enter key on, every call: sh starts cat, cat reads the file, sh says how it ended
        os._request('trace.start', {'all': True, 'interrupts': True, 'limit': LIMIT})
        os._press('enter')
        spawned = False
        for _ in range(400):
            spawned = spawned or any('loader: loading MBIN' in line for line in os._log[logged:])
            if spawned and live(os) == before:
                break
            os._request('screen.next_frame', {}, timeout=30)
        else:
            raise SystemExit('cat never ended')
        for _ in range(3):   # sh writes "[pid … exited with 0]" and its prompt
            os._request('screen.next_frame', {}, timeout=30)
        stop = os._request('trace.stop', {})
        if stop.get('truncated'):
            raise SystemExit(f'the trace was cut at {LIMIT:,} events')
        os._request('trace.write', {'path': str(run / 'trace-cat.json')}, timeout=300)
        meta['cat'] = machine(os)
        meta['cat']['log'] = [line.rstrip('\n') for line in os._log[logged:] if line.startswith('loader:')]
        meta['cat']['term'] = text_of(term, 'exited with')
        # the Editor: x, then Ctrl+S, which asks for a name; recorded from the Enter key that confirms it
        os.raise_window('Editor')
        os.get_by_test_id('editor-text').click()
        os._type(TYPED)
        os._press('s', 2)
        expect(os.get_by_role('window', name='Save As')).to_be_visible()
        os.get_by_test_id('editor-name').fill(SAVED)
        os._request('trace.start', {'all': True, 'interrupts': True, 'limit': LIMIT})
        os._press('enter')
        size_at = None
        for _ in range(400):
            with open(run / 'disk.img', 'rb') as f:   # the device writes the host file at once: the record says when it is done
                f.seek(c['ENTRY_BLOCK'] * c['BLOCK_SIZE'])
                table = f.read(c['BLOCK_SIZE'])
            name = SAVED.encode().ljust(c['NAME_MAX'], b'\0')
            hit = next((i for i in range(c['MAX_FILES']) if table[i * 32:i * 32 + 16] == name), None)
            if hit is not None and struct.unpack_from('>I', table, hit * 32 + 20)[0] == len(TYPED):
                size_at = hit
                break
            os._request('screen.next_frame', {}, timeout=30)
        else:
            raise SystemExit('the save never reached the disk')
        for _ in range(3):
            os._request('screen.next_frame', {}, timeout=30)
        stop = os._request('trace.stop', {})
        if stop.get('truncated'):
            raise SystemExit(f'the trace was cut at {LIMIT:,} events')
        os._request('trace.write', {'path': str(run / 'trace-save.json')}, timeout=300)
        meta['save'] = machine(os)
        meta['save']['status'] = text_of(os.get_by_test_id('editor-status'), 'saved')
        meta['save']['title'] = os.get_by_role('window', name='Editor').snapshot().text
        meta['save']['record'] = size_at
    meta['seconds'] = round(time.monotonic() - started)
    meta['date'] = datetime.datetime.now().astimezone().isoformat(timespec='seconds')
    (run / 'meta.json').write_text(json.dumps(meta), encoding='utf-8')
    return meta


def symbol_addresses(run):
    out = []
    for line in (run / 'kernel_linked.mbin.map').read_text(encoding='utf-8').splitlines():
        if line.startswith('0x'):
            out.append(int(line.split(' ', 1)[0], 16))
    return out


# ---- reading a recorded stretch ----

SKIP = {'irq_trampoline', 'irq_dispatch.entry'}   # they never return (see whole/record_films.calls_in)


class Calls:
    """The calls of a recorded stretch, per thread: [function, thread, first, last, depth, outer function, syscall, program].
    A thread's stack holds its program's calls and, above them, the kernel's while it serves the thread."""

    def __init__(self, events):
        self.events = events
        self.calls, self.ops = [], []
        stacks, during, op = {}, {}, {}
        for ev in events:
            t, k, i = ev['t'], ev['k'], ev['i']
            st = stacks.setdefault(t, [])
            if k == 'irq':
                during[t] = ev.get('service') or ev.get('syscall') or '+'.join(ev['cause'])
                continue
            if k not in ('enter', 'exit') or ev['f'] in SKIP:
                continue
            f = ev['f']
            if k == 'enter':
                if f == 'irq_resume':
                    during[t] = None
                rec = [f, t, i, None, len(st), st[-1][0][0] if st else None, during.get(t), ev['p']]
                st.append((rec, ev['p']))
                self.calls.append(rec)
                if f in ('ssd.read_block', 'ssd.write_block'):
                    op[t] = {'op': 'R' if f == 'ssd.read_block' else 'W', 'a': i, 'during': during.get(t),
                             'in': [r[0] for r, p in st[:-1] if p == 'kernel' and (r[0].startswith('fs.') or r[0].startswith('console.'))],
                             'writes': [], 'polls': []}
                elif f == 'mem.read_word' and t in op and any(r[0] == 'ssd.wait_for_completion' for r, _ in st):
                    op[t]['polls'].append(i)
            else:
                for j in range(len(st) - 1, -1, -1):
                    if st[j][0][0] == f:
                        for r, _ in st[j:]:
                            r[3] = i
                        del st[j:]
                        break
                if t in op:
                    if f == 'mem.write_word' and not any(r[0] == 'ssd.wait_for_completion' for r, _ in st):
                        op[t]['writes'].append(i)
                    elif f == 'ssd.wait_for_completion':
                        op[t]['done'] = i
                    elif f in ('ssd.read_block', 'ssd.write_block'):
                        o = op.pop(t)
                        o['b'] = i
                        o['t'] = t
                        o['cmd'] = o['writes'][2] if len(o['writes']) >= 3 else None
                        self.ops.append(o)

    def named(self, f, t=None, p='kernel'):
        return [r for r in self.calls if r[0] == f and (t is None or r[1] == t) and (p is None or r[7] == p)]

    def one(self, f, t=None, k=0, p='kernel'):
        found = self.named(f, t, p)
        if len(found) <= k:
            raise SystemExit(f'the run has no {f} (#{k}) on thread {t}')
        return found[k]

    def inside(self, f, outer):
        return [r for r in self.calls if r[0] == f and r[1] == outer[1] and outer[2] <= r[2] and (r[3] or r[2]) <= outer[3]]

    def syscalls(self, t):
        """The thread's syscalls: [name, irq at, the instruction its handler leaves at (enter irq_resume)]."""
        out = []
        for n, ev in enumerate(self.events):
            if ev['k'] == 'irq' and ev['t'] == t and 'syscall' in ev:
                end = next((e['i'] for e in self.events[n + 1:] if e['k'] == 'enter' and e.get('f') == 'irq_resume' and e['t'] == t), None)
                out.append([ev.get('service') or ev['syscall'], ev['i'], end])
        return out

    def irqs(self, t, cause):
        out = []
        for n, ev in enumerate(self.events):
            if ev['k'] == 'irq' and ev['t'] == t and cause in ev['cause']:
                end = next((e['i'] for e in self.events[n + 1:] if e['k'] == 'exit' and e.get('f') == 'irq_resume' and e['t'] == t), None)
                out.append({'at': ev['i'], 'cause': ev['cause'], 'end': end, 'syscall': ev.get('service') or ev.get('syscall')})
        return out


def thread_of(events, program):
    ts = {ev['t'] for ev in events if ev['p'] == program and ev['k'] in ('enter', 'exit')}
    if len(ts) != 1:
        raise SystemExit(f'{program} ran on threads {ts}')
    return ts.pop()


def span(r):
    return [r[2], r[3]]


def read_sizes(size, chunk, payload):
    """fs.read as the code does it, for a file read from offset 0 in pieces of `chunk`: [(offset, got, blocks read)]."""
    out, offset = [], 0
    while True:
        remaining = size - offset
        if remaining <= 0:
            out.append((offset, 0, 0))
            return out
        want = min(chunk, remaining)
        skip = offset // payload
        first = offset % payload
        blocks = skip + 1 + (first + want - 1) // payload
        out.append((offset, want, blocks))
        offset += want


def op_out(o, block, why):
    return {'op': o['op'], 'block': block, 'why': why, 'during': o['during'], 'a': o['a'], 'cmd': o['cmd'], 'polls': o['polls'],
            'done': o['done'], 'b': o['b']}


def follow_cat(raw, programs, c, disk, meta):
    import record_films  # noqa: E402  the whole map's reader of the same kind of log
    events, labels, spaces = record_films.named(raw, programs)
    calls = Calls(events)
    sh, cat = thread_of(events, 'sh'), thread_of(events, 'cat')
    recs = {r['path']: r for r in disk['records']}
    exe, readme = recs['bin/cat'], recs['readme.txt']
    spawn = next(s for s in calls.syscalls(sh) if s[0] == 'PROC_SPAWN')
    cat_calls = calls.syscalls(cat)
    ops = []
    reads = [r for r in calls.named('fs.read') if r[1] in (sh, cat)]
    plan = {}
    # the spawn's fs.read reads the executable whole; each of cat's reads asks for CHUNK bytes
    sizes = read_sizes(readme['size'], c['CHUNK'], c['PAYLOAD'])
    for o in calls.ops:
        if o['t'] not in (sh, cat):
            continue
        inner = o['in'][-1] if o['in'] else None
        if inner in ('fs.find_entry_in', 'fs.load_entry'):
            ops.append(op_out(o, c['ENTRY_BLOCK'], inner))
        elif inner == 'fs.read':
            r = next(x for x in reads if x[2] <= o['a'] <= x[3])
            plan.setdefault(r[2], []).append(o)
            ops.append(op_out(o, None, inner))
        else:
            raise SystemExit(f'an SSD command under {o["in"]}: the chapter does not expect it')
    # which block each fs.read moved: the file's chain, from where its offset stood
    want = [(exe, 0, exe['size'])] + [(readme, off, got) for off, got, _ in sizes]
    if len(reads) != len(want):
        raise SystemExit(f'{len(reads)} calls of fs.read, the code says {len(want)}')
    detail = []
    for r, (rec, off, got) in zip(reads, want):
        moved = plan.get(r[2], [])
        need = [] if not got else rec['chain'][off // c['PAYLOAD']:(off + got - 1) // c['PAYLOAD'] + 1]
        if len(moved) != len(need):
            raise SystemExit(f'fs.read at {r[2]:,} moved {len(moved)} blocks, the code says {len(need)}')
        for o, b in zip(moved, need):
            next(x for x in ops if x['a'] == o['a'])['block'] = b
        words = calls.inside('mem.copy_words', r)
        detail.append({'file': rec['path'], 'offset': off, 'got': got, 'span': span(r), 'blocks': need,
                       'words': [span(w) for w in words], 'bytes': len(calls.inside('fs.set_ram_byte', r))})
    # what the machine held at the end: the buffer, the staging buffer, the descriptors
    m = meta['cat']
    g_buf = bytes.fromhex(m['g_buf'])
    last = ops[-1]['block']
    with open(disk['path'], 'rb') as f:
        f.seek(last * c['BLOCK_SIZE'])
        if f.read(c['BLOCK_SIZE']) != g_buf:
            raise SystemExit(f'g_buf does not hold block {last}, the last one read')
    io = bytes.fromhex(m['g_io'])
    # g_io holds the second piece at its start and, after it, what is left of the first
    text = disk['readme']['text'].encode()
    first_piece = text[:sizes[0][1]]
    second = text[sizes[1][0]:sizes[1][0] + sizes[1][1]]
    if io[:len(second)] != second or io[len(second):len(first_piece)] != first_piece[len(second):]:
        raise SystemExit('g_io does not hold the last piece over the first')
    fd = fd_rows(m['g_fd_table'], c)
    row = fd[3]
    if (row['entry'], row['offset'], row['first'], row['size']) != (readme['i'], readme['size'], readme['first'], readme['size']):
        raise SystemExit(f'descriptor 3 after cat: {row}')
    term = m['term']
    shown = term[term.rfind(f'$ {COMMAND}'):]
    if text.decode() not in shown.replace('\r', ''):
        raise SystemExit('the Terminal does not show readme.txt as it is on the disk')
    pid = re.search(r'\[pid (\d+) exited with (\d+)\]', shown)
    # the stretch, in instructions from the Enter key
    main = calls.one('app.main', cat, p='cat')
    exe_open = next(r for r in calls.named('fs.open', sh) if spawn[1] <= r[2] <= spawn[2])
    sp = calls.one('console.spawn_file', sh)
    loader = calls.one('loader.spawn_from_buffer', sh)
    rd_open = next(r for r in calls.named('fs.open', cat))
    find = [span(r) for r in calls.named('fs.find_entry_in') if r[1] in (sh, cat)]
    names = [span(r) for r in calls.named('fs.name_match') if r[1] in (sh, cat)]
    copy_out = [span(r) for r in calls.named('user_memory.copy_out', cat) if any(s[1] <= r[2] <= s[2] for s in cat_calls if s[0] == 'FS_READ')]
    out = {
        'threads': {'sh': sh, 'cat': cat}, 'pid': int(pid.group(1)) if pid else None, 'exit': int(pid.group(2)) if pid else None,
        'spawn': spawn[1:], 'spawn_file': span(sp), 'exe_open': span(exe_open), 'loader': span(loader), 'main': main[2],
        'syscalls': [s for s in cat_calls], 'open': span(rd_open), 'find': find, 'name_match': names,
        'ops': ops, 'reads': detail, 'copy_out': copy_out,
        'ssd_irqs': calls.irqs(cat, 'ssd') + calls.irqs(sh, 'ssd'),
        'writes': [s for s in cat_calls if s[0] == 'WRITE'],
        'end': next(s[1] for s in cat_calls if s[0] == 'EXIT'),
        'g_buf': m['g_buf_addr'], 'g_buf_block': last, 'g_io': io[:c['CHUNK']].hex(), 'fd': fd,
        'log': m['log'], 'term': shown.rstrip().split('\n'),
    }
    out['ssd_irqs'].sort(key=lambda x: x['at'])
    return out


def fd_rows(hexed, c):
    b = bytes.fromhex(hexed)
    w = [int.from_bytes(b[i:i + 4], 'big') for i in range(0, len(b), 4)]
    rows = []
    for s in range(c['FD_MAX']):
        x = w[s * FD_WORDS:(s + 1) * FD_WORDS]
        rows.append({'tag': x[0], 'serial': x[1], 'entry': x[2], 'offset': x[3], 'first': x[4], 'size': x[5], 'flags': x[6],
                     'owner': x[8] if x[7] else None})
    return rows


def follow_save(raw, programs, c, before, after, meta):
    import record_films  # noqa: E402
    events, labels, spaces = record_films.named(raw, programs)
    calls = Calls(events)
    ed = thread_of(events, 'editor')
    new = next(r for r in after['records'] if r['path'] == SAVED)
    if new['chain'] != [new['first']] or new['size'] != len(TYPED):
        raise SystemExit(f'{SAVED} on the disk: {new}')
    ops = []
    for o in calls.ops:
        if o['t'] != ed:
            continue
        inner = o['in'][-1] if o['in'] else None
        if inner in ('fs.find_entry_in', 'fs.find_free_entry', 'fs.load_entry'):
            ops.append(op_out(o, c['ENTRY_BLOCK'], inner))
        elif inner == 'fs.alloc_block':
            ops.append(op_out(o, c['BITMAP_BLOCK'], inner))
        elif inner == 'fs.make_entry':
            # make_entry writes the new file's first block (zeros), then the block of records
            n = sum(1 for x in ops if x['why'] == 'fs.make_entry')
            ops.append(op_out(o, new['first'] if n == 0 else c['ENTRY_BLOCK'], inner))
        elif inner == 'fs.write':
            ops.append(op_out(o, new['first'], inner))
        elif inner == 'fs.finish_write':
            ops.append(op_out(o, c['ENTRY_BLOCK'], inner))
        else:
            raise SystemExit(f'an SSD command under {o["in"]} in the save')
    kinds = [(o['op'], o['block']) for o in ops]
    E, B, F = c['ENTRY_BLOCK'], c['BITMAP_BLOCK'], new['first']
    expect_ = [('R', E), ('R', E), ('R', E), ('R', B), ('W', B), ('W', F), ('R', E), ('W', E), ('R', E), ('R', E), ('R', E), ('R', F), ('R', F), ('W', F), ('R', E), ('W', E)]
    if kinds != expect_:
        raise SystemExit(f'the save moved {kinds}; the code says {expect_}')
    with open(after['path'], 'rb') as fa, open(before['path'], 'rb') as fb:
        changed = []
        for n in sorted(set(range(c['DATA_START'] + 64)) | set(range(c['KERNEL_BLOCK'], c['KERNEL_BLOCK'] + 64))):
            fa.seek(n * c['BLOCK_SIZE']); fb.seek(n * c['BLOCK_SIZE'])
            if fa.read(c['BLOCK_SIZE']) != fb.read(c['BLOCK_SIZE']):
                changed.append(n)
        fa.seek(F * c['BLOCK_SIZE'])
        data = fa.read(c['BLOCK_SIZE'])
        fa.seek(c['ENTRY_BLOCK'] * c['BLOCK_SIZE'])
        table = fa.read(c['BLOCK_SIZE'])
    m = meta['save']
    if bytes.fromhex(m['g_buf']) != table:
        raise SystemExit('after the save, g_buf is not the block of records on the disk')
    byte = F >> 3
    fd = fd_rows(m['g_fd_table'], c)
    row = fd[3]
    if (row['entry'], row['first'], row['size']) != (new['i'], new['first'], new['size']):
        raise SystemExit(f'descriptor 3 after the save: {row}')
    spans = {name: [span(r) for r in calls.named(name, ed)] for name in
             ('fs.remove', 'fs.create', 'fs.make_entry', 'fs.find_entry_in', 'fs.find_free_entry', 'fs.alloc_block', 'fs.zero_buf', 'fs.store_name',
              'fs.open', 'fs.write', 'fs.finish_write', 'fs.close')}
    spans['Editor.write_to'] = [span(r) for r in calls.named('Editor.write_to', ed, p='editor')]
    return {
        'thread': ed, 'ops': ops, 'spans': spans, 'syscalls': calls.syscalls(ed), 'ssd_irqs': calls.irqs(ed, 'ssd'),
        'changed': changed, 'record': new, 'record_at': new['i'] * c['ENTRY_SIZE'],
        'bitmap': {'byte': byte, 'before': before['bitmap']['bytes'].get(str(byte), 0), 'after': after['bitmap']['bytes'].get(str(byte), 0)},
        'block_head': data[:16].hex(), 'block_nonzero': sum(1 for b in data if b),
        'fd': fd, 'g_io': bytes.fromhex(m['g_io'])[:16].hex(), 'status': m['status'], 'title': m['title'],
        'free_before': next(i for i in range(c['MAX_FILES']) if i not in {r['i'] for r in before['records']}),
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--build', type=Path, default=ROOT / 'build')
    ap.add_argument('--keep', type=Path, help='keep the raw run (traces, memory, the disk copy) here')
    ap.add_argument('--raw', type=Path, help='only re-read a run kept with --keep')
    args = ap.parse_args()
    repos = pins()
    c = facts(repos)
    SANDBOX.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='run-', dir=SANDBOX) as tmp:
        if args.raw:
            run = args.raw
        else:
            run = trace.copy_build(args.build, Path(tmp))
            trace.copy_sparse(run / 'disk.img', run / 'disk-before.img')
            drive(run, c)
            if args.keep:
                args.keep.mkdir(parents=True, exist_ok=True)
                for p in run.iterdir():
                    if p.is_file() and p.name != 'profile.json':
                        if p.suffix == '.img':
                            trace.copy_sparse(p, args.keep / p.name)
                        else:
                            shutil.copy2(p, args.keep / p.name)
                    elif p.is_dir():
                        shutil.copytree(p, args.keep / p.name, dirs_exist_ok=True)
        programs = trace.load_programs(run)
        build = trace.build_info(run, programs)
        meta = json.loads((run / 'meta.json').read_text(encoding='utf-8'))
        before = read_disk(run / 'disk-before.img', c, run / 'user')
        before['path'] = str(run / 'disk-before.img')
        after = read_disk(run / 'disk.img', c, run / 'user')
        after['path'] = str(run / 'disk.img')
        cat = follow_cat(json.loads((run / 'trace-cat.json').read_text(encoding='utf-8')), programs, c, before, meta)
        save = follow_save(json.loads((run / 'trace-save.json').read_text(encoding='utf-8')), programs, c, before, after, meta)
    disk = {k: v for k, v in before.items() if k != 'path'}
    st = (args.build / 'disk.img').stat()
    disk['host_bytes'] = st.st_blocks * 512   # the build's own image, not the copy this run made
    out = {
        'title': 'ファイル：読むコードと、追う 1 回',
        'sources': sources(repos, '', OS_, KER, EMU, STD),
        'code': cut(EXCERPTS, repos),
        'facts': c,
        'disk': disk,
        'cat': cat,
        'save': save,
        'recorded': {'date': meta['date'], 'seconds': meta['seconds'], 'sources': build['sources'], 'command': COMMAND, 'saved': SAVED, 'typed': TYPED},
        'exercises': exercises(),
    }
    # what this prints, kept too, for the exercise that runs it
    said = (f"wrote {(OUT / 'chapter.json').relative_to(ROOT)}: {len(out['code'])} excerpts\n"
            f"cat readme.txt: {len(cat['ops'])} block reads ({sum(1 for o in cat['ops'] if o['block'] == c['ENTRY_BLOCK'])} of block 1), "
            f"cat ended at instruction {cat['end']:,}\n"
            f"save of {SAVED}: {len(save['ops'])} block transfers, blocks {', '.join(map(str, save['changed']))} changed\n")
    out['exercises']['ex4'] = {'sh': 'python3 docs/atlas/pages/learn-files/record.py', 'out': said}
    OUT.mkdir(exist_ok=True)
    (OUT / 'chapter.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(said, end='')


if __name__ == '__main__':
    main()
