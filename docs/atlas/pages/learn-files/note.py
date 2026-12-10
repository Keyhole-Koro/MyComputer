"""第 10 章の「やってみる」: a program run from the Terminal writes a file, and you find the file in the disk image.

    python3 docs/atlas/pages/learn-files/note.py

It writes a program of a few lines (note.unsafe.mln, the SOURCE below): create note.txt, write "abc", seek back to
the start, write "XY", seek to the start again and read the file. It builds the program with the toolchain as
qa/runners/build_user_apps.py builds the console programs, and puts it in /bin of a copy of build/disk.img: one more
record in block 1, its blocks taken from the bitmap, every other block as the build has it. It boots the system on
that copy, types `note` into the Terminal and prints what the Terminal showed. Then it reads the copy, as the
chapter's first exercise does: note.txt's record, and the first bytes of its block. Everything it makes is under
build/course-sandbox/learn-files/note/; the build's own disk is only read. Needs `make build` first. About 10 s.
"""
from __future__ import annotations

import argparse
import os
import shutil
import struct
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
WORK = ROOT / 'build' / 'course-sandbox' / 'learn-files' / 'note'
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
sys.dont_write_bytecode = True

B, PAYLOAD, ROWS, ROW = 65536, 65532, 2048, 32
SOURCE = '''namespace app;

import ulib from "{ulib}";
import fs from "@std/hosted/fs.mln";
import {{ FsChunk }} from "@std/hosted/fs.mln";
import {{ Text }} from "@std/text/text.mln";
import {{ Result }} from "@std/core/result.mln";
import {{ FsError, SeekWhence }} from "@contracts/io/fs.contract.mln";

// note: writes "abc", moves the offset back to 0, writes "XY",
// and reads the file from its start.
export i32 main() {{
    i32 fd = case fs.create("note.txt") of {{
        Ok(v) -> v;
        Err(e) -> ({{ ulib.println(e.describe()); return 1; }});
    }};
    fs.write(fd, "abc");
    fs.seek(fd, 0, SeekWhence::Set);
    fs.write(fd, "XY");
    fs.seek(fd, 0, SeekWhence::Set);
    FsChunk chunk = case fs.read(fd) of {{
        Ok(v) -> v;
        Err(e) -> ({{ ulib.println(e.describe()); return 1; }});
    }};
    fs.close(fd);
    ulib.print("note.txt: ");
    ulib.println(chunk.text.as_str());
    return chunk.got;
}}
'''


def build_program(work: Path) -> Path:
    from qa.runners.build_toolchain import Builder, Target
    from qa.runners.build_user_apps import USER_CODE_BASE, USER_DIR
    src = work / 'note.unsafe.mln'
    ulib = os.path.relpath(USER_DIR / 'lib' / 'ulib.mln', work)
    src.write_text(SOURCE.format(ulib=ulib), encoding='utf-8')
    out = work / 'note.mbin'
    with open(work / 'build.log', 'w', encoding='utf-8') as log:
        Builder(work / 'obj', out=log).build([Target(roots=[USER_DIR / 'lib' / 'start.masm', src], out=out, base=USER_CODE_BASE, header=True)])
    return out


def rows(table):
    for i in range(ROWS):
        name, first, size, flags, parent = struct.unpack_from('>16sIIII', table, i * ROW)
        yield i, name.rstrip(b'\0').decode('ascii', 'replace'), first, size, flags, parent


def put_in_bin(image: Path, name: str, data: bytes):
    """Adds /bin/<name> to an MFS image as mkfs.py lays a file out: the first free record, the first free blocks."""
    with open(image, 'r+b') as f:
        f.seek(1 * B)
        table = bytearray(f.read(B))
        f.seek(2 * B)
        bitmap = bytearray(f.read(B))
        rs = list(rows(table))
        bin_row = next(i for i, n, first, _, flags, parent in rs if n == 'bin' and first and flags & 1 and parent == 0)
        free = next(i for i, _, first, *_ in rs if not first)
        chunks = [data[i:i + PAYLOAD] for i in range(0, len(data), PAYLOAD)] or [b'']
        blocks, b = [], 3
        for _ in chunks:
            while bitmap[b >> 3] >> (b & 7) & 1:
                b += 1
            bitmap[b >> 3] |= 1 << (b & 7)
            blocks.append(b)
        for j, (block, chunk) in enumerate(zip(blocks, chunks)):
            buf = bytearray(B)
            struct.pack_into('>I', buf, 0, blocks[j + 1] if j + 1 < len(blocks) else 0)
            buf[4:4 + len(chunk)] = chunk
            f.seek(block * B)
            f.write(buf)
        table[free * ROW:(free + 1) * ROW] = name.encode().ljust(16, b'\0') + struct.pack('>IIII', blocks[0], len(data), 0, bin_row + 1)
        f.seek(1 * B)
        f.write(table)
        f.seek(2 * B)
        f.write(bitmap)
    return free, blocks


def run(build: Path = ROOT / 'build', work: Path = WORK):
    """Builds note, puts it on a copy of the disk, runs it in the Terminal; returns what was seen."""
    from myprofiler import trace
    from mydomtester import MyOS, expect
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    program = build_program(work)
    disk = work / 'disk.img'
    trace.copy_sparse(build / 'disk.img', disk)
    data = program.read_bytes()
    row, blocks = put_in_bin(disk, 'note', data)
    seen = {'program': len(data), 'row': row, 'blocks': blocks, 'source': (work / 'note.unsafe.mln').read_text(encoding='utf-8')}
    with MyOS.launch(build / 'firmware_linked.mbin', disk=disk) as os_:
        term = os_.get_by_test_id('terminal')
        expect(term).to_be_visible()
        expect(os_.get_by_role('window', name='Editor')).to_be_visible()
        os_.raise_window('Terminal')
        term.click()
        os_._type('note')
        os_._press('enter')
        deadline, text = time.monotonic() + 30, ''
        while time.monotonic() < deadline:
            node = term.snapshot()
            text = node.value or node.text
            tail = text[text.rfind('$ note'):]
            if '[pid' in tail and ']' in tail[tail.find('[pid'):]:
                break
        tail = text[text.rfind('$ note'):]
        seen['terminal'] = [line for line in tail.split('\n') if line.strip()][:3]
    with open(disk, 'rb') as f:
        f.seek(1 * B)
        table = f.read(B)
        hit = next(((i, first, size, flags, parent) for i, n, first, size, flags, parent in rows(table) if n == 'note.txt' and parent == 0), None)
        seen['record'] = hit
        if hit:
            f.seek(hit[1] * B)
            head = f.read(16)
            seen['head'] = head.hex()
            seen['text'] = head[4:4 + hit[2]].decode('ascii', 'replace')
    disk.unlink(missing_ok=True)   # 1 GiB, mostly holes; the program and its build stay
    return seen


def report(seen):
    out = [f"note: {seen['program']:,} bytes, put in /bin of a copy of the disk (row {seen['row']}, block {', '.join(map(str, seen['blocks']))})",
           'Terminal:', *[f'  {line}' for line in seen.get('terminal', [])]]
    r = seen.get('record')
    if r:
        i, first, size, flags, parent = r
        out += ['the copy of the disk, afterwards:',
                f'  block 1, row {i} (byte {i * ROW}): note.txt  first {first}  size {size}  flags {flags}  parent {parent}',
                f"  block {first}: {' '.join(seen['head'][j:j + 8] for j in range(0, 32, 8))}  -> {seen['text']!r}"]
    else:
        out.append('the copy of the disk has no note.txt')
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--build', type=Path, default=ROOT / 'build')
    args = ap.parse_args()
    print('\n'.join(report(run(args.build))))


if __name__ == '__main__':
    main()
