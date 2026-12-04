"""Records how the files sit on MyComputer's disk, read from build/disk.img without running anything.

disk/data/disk.json: the image's superblock (block 0), every record in use in the directory-entry table
(block 1) with its 32 bytes, the allocation bitmap (block 2), and every block the bitmap or a record's chain
uses: its next-block link, how many of its bytes hold something, its first bytes, the bytes where its data
ends, and a coarse picture of what each 16 bytes of it are (link, .mbin header, code, data, text, record,
bitmap, kernel image, or unused) and whether they are all zero.

The geometry comes from system/MyOS/src/fs/fs_config.mln, the kernel's place from tools/mkfs.py and where the
firmware loads it from system/MyFirmware/src/fw/main.unsafe.mln, so the page reads the image the way they do. The image is only read, a block at a time (it is a sparse 1 GiB
file). Each file is also compared with the build's own copy (build/user/<name>.mbin, kernel_linked.mbin).
"""
from __future__ import annotations

import argparse
import datetime
import importlib.util
import json
import os
import re
import struct
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
from myprofiler import trace  # noqa: E402

FS_CONFIG = ROOT / 'system' / 'MyOS' / 'src' / 'fs' / 'fs_config.mln'
FS_CODE = ROOT / 'system' / 'MyOS' / 'src' / 'fs' / 'fs.unsafe.mln'
MKFS = ROOT / 'tools' / 'mkfs.py'
FIRMWARE = ROOT / 'system' / 'MyFirmware' / 'src' / 'fw' / 'main.unsafe.mln'
TEXEL = 16          # bytes per cell of a block's picture: a 64 KiB block is 64 x 64 of them
HEAD = 48           # bytes kept from the start of each block
AROUND = 16         # bytes kept on each side of where a block's data ends
MBIN_MAGIC = 0x4D42494E
MBIN_FIELDS = ('magic', 'version', 'entry', 'text_offset', 'text_size', 'data_offset', 'data_size', 'bss_size',
               'sections_offset')


def constants(path):
    """Every `export const i32 NAME = value;` in an .mln file."""
    out = {}
    for name, value in re.findall(r'export\s+const\s+i32\s+(\w+)\s*=\s*(0x[0-9A-Fa-f]+|\d+)\s*;', path.read_text(encoding='utf-8')):
        out[name] = int(value, 0)
    return out


def firmware_constants(path):
    """The firmware's top-level `i32 NAME = value;` lines: where it loads the kernel from and to."""
    return {name: int(value, 0) for name, value in re.findall(r'^i32\s+(\w+)\s*=\s*(0x[0-9A-Fa-f]+|\d+)\s*;', path.read_text(encoding='utf-8'), re.M)}


def load_mkfs():
    spec = importlib.util.spec_from_file_location('atlas_disk_mkfs', MKFS)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def runs(letters):
    """'CCCDD' as 'C3D2'."""
    out, last, count = [], None, 0
    for c in letters:
        if c == last:
            count += 1
        else:
            if last:
                out.append(f'{last}{count}')
            last, count = c, 1
    if last:
        out.append(f'{last}{count}')
    return ''.join(out)


def picture(data, region):
    """One letter per TEXEL bytes: the region most of them are in, lower case when they are all zero."""
    letters = []
    for start in range(0, len(data), TEXEL):
        seen = {}
        for b in range(start, start + TEXEL):
            r = region(b)
            seen[r] = seen.get(r, 0) + 1
        letter = max(seen.items(), key=lambda kv: (kv[1], kv[0] != 'S'))[0]
        letters.append(letter if any(data[start:start + TEXEL]) else letter.lower())
    return runs(letters)


def end_of(data, at):
    """The bytes on each side of `at`, where a block's data ends."""
    return {'at': at, 'before': data[max(0, at - AROUND):at].hex(), 'after': data[at:at + AROUND].hex(),
            'stray': sum(1 for b in data[at:] if b)}


def record(args):
    fs = constants(FS_CONFIG)
    code = constants(FS_CODE)
    mkfs = load_mkfs()
    size_block, count = fs['BLOCK_SIZE'], fs['BLOCK_COUNT']
    entry_size, name_max = fs['ENTRY_SIZE'], fs['NAME_MAX']
    flag_dir = code['FLAG_DIR']
    image = args.build / 'disk.img'
    stat = image.stat()
    with image.open('rb') as f:
        def block(n):
            f.seek(n * size_block)
            data = f.read(size_block)
            return data + bytes(size_block - len(data))

        sb = block(fs['SB_BLOCK'])
        magic, version, max_files = struct.unpack_from('>III', sb, 0)
        superblock = {'block': fs['SB_BLOCK'], 'hex': sb[:16].hex(), 'magic': magic, 'version': version,
                      'max_files': max_files, 'nonzero': sum(1 for b in sb if b), 'last_nonzero': max((i for i, b in enumerate(sb) if b), default=-1)}

        table = block(fs['ENTRY_BLOCK'])
        entries, dirty = [], 0
        for i in range(fs['MAX_FILES']):
            raw = table[i * entry_size:(i + 1) * entry_size]
            first, size, flags, parent = struct.unpack_from('>IIII', raw, name_max)
            if first == 0:
                dirty += any(raw)
                continue
            name = raw[:name_max].split(b'\0')[0].decode('ascii', 'replace')
            entries.append({'i': i, 'raw': raw.hex(), 'name': name, 'first': first, 'size': size, 'flags': flags,
                            'parent': parent, 'dir': bool(flags & flag_dir)})
        by_index = {e['i']: e for e in entries}
        for e in entries:
            parts, at, seen = [e['name']], e, set()
            while at['parent'] and at['parent'] - 1 in by_index and at['i'] not in seen:
                seen.add(at['i'])
                at = by_index[at['parent'] - 1]
                parts.append(at['name'])
            e['path'] = '/' + '/'.join(reversed(parts))

        bm = block(fs['BITMAP_BLOCK'])
        bits = [n for n in range(count) if bm[n >> 3] >> (n & 7) & 1]
        ranges = []
        for n in bits:
            if ranges and ranges[-1][1] == n - 1:
                ranges[-1][1] = n
            else:
                ranges.append([n, n])
        bitmap = {'block': fs['BITMAP_BLOCK'], 'bytes': count // 8, 'set': ranges, 'count': len(bits),
                  'nonzero': {str(i): bm[i] for i in range(count // 8) if bm[i]},
                  'beyond': sum(1 for b in bm[count // 8:] if b)}

        # Who owns each block: the three system blocks, each record's chain, the kernel image.
        owner = {fs['SB_BLOCK']: 'super', fs['ENTRY_BLOCK']: 'table', fs['BITMAP_BLOCK']: 'bitmap'}
        blocks = {}
        problems = []
        payload = fs['PAYLOAD']
        user = args.build / 'user'
        for e in entries:
            chain, n, content = [], e['first'], bytearray()
            while n and n not in chain and len(chain) < count:
                if n >= count:
                    problems.append(f'{e["path"]}: link to block {n}, past the disk')
                    break
                chain.append(n)
                data = block(n)
                content += data[4:]
                n = struct.unpack_from('>I', data, 0)[0]
            if n:
                problems.append(f'{e["path"]}: chain does not end')
            e['chain'] = chain
            body = bytes(content[:e['size']])
            if e['size'] > len(chain) * payload:
                problems.append(f'{e["path"]}: {e["size"]} bytes in {len(chain)} blocks')
            mbin = None
            if len(body) >= 36 and struct.unpack_from('>I', body, 0)[0] == MBIN_MAGIC:
                mbin = dict(zip(MBIN_FIELDS, struct.unpack_from('>9I', body, 0)))
                e['mbin'] = mbin
            elif not e['dir']:
                try:
                    e['text'] = body.decode('utf-8') if len(body) <= 4096 else None
                except UnicodeDecodeError:
                    pass
            twin = user / f'{e["name"]}.mbin'
            if not e['dir'] and twin.is_file():
                e['same_as'] = {'path': f'build/user/{twin.name}', 'equal': twin.read_bytes() == body}
            for k, b in enumerate(chain):
                if b in owner:
                    problems.append(f'block {b} is in two places: {owner[b]} and {e["path"]}')
                owner[b] = e['i']

            def region(byte, k=None):
                if byte < 4:
                    return 'L'
                at = k * payload + byte - 4
                if e['dir'] or at >= e['size']:
                    return 'S'
                if mbin:
                    if at < 36:
                        return 'H'
                    if mbin['text_offset'] <= at < mbin['text_offset'] + mbin['text_size']:
                        return 'C'
                    if mbin['data_offset'] <= at < mbin['data_offset'] + mbin['data_size']:
                        return 'D'
                    return 'F'
                return 'T' if 'text' in e else 'F'
            for k, b in enumerate(chain):
                data = block(b)
                link = struct.unpack_from('>I', data, 0)[0]
                used = 4 + max(0, min(payload, e['size'] - k * payload)) if not e['dir'] else 4
                blocks[b] = {'n': b, 'owner': e['i'], 'k': k, 'link': link, 'used': used, 'head': data[:HEAD].hex(),
                             'end': end_of(data, used), 'tex': picture(data, lambda byte, k=k: region(byte, k))}

        kernel_at, kernel_file = mkfs.KERNEL_BLOCK, args.build / 'kernel_linked.mbin'
        kernel_bytes = kernel_file.read_bytes() if kernel_file.is_file() else b''
        kernel_blocks = (len(kernel_bytes) + size_block - 1) // size_block
        on_disk = bytearray()
        for k in range(kernel_blocks):
            b = kernel_at + k
            data = block(b)
            on_disk += data
            if b in owner:
                problems.append(f'block {b} is in two places: {owner[b]} and the kernel')
            owner[b] = 'kernel'
            used = min(size_block, len(kernel_bytes) - k * size_block)
            blocks[b] = {'n': b, 'owner': 'kernel', 'k': k, 'used': used, 'head': data[:HEAD].hex(),
                         'end': end_of(data, used), 'tex': picture(data, lambda byte, used=used: 'K' if byte < used else 'S')}
        fw = firmware_constants(FIRMWARE)
        first = block(kernel_at)
        end = struct.unpack_from('>I', first, 4)[0]
        kernel = {'block': kernel_at, 'blocks': kernel_blocks, 'max_blocks': mkfs.KERNEL_BLOCKS, 'bytes': len(kernel_bytes),
                  'file': 'build/kernel_linked.mbin', 'equal': bytes(on_disk[:len(kernel_bytes)]) == kernel_bytes,
                  'end': end, 'firmware': {k: fw.get(k) for k in ('KERNEL_BASE', 'KERNEL_BLOCK', 'MAX_KERNEL_BLOCKS', 'BLOCK_BYTES')}}
        if fw.get('KERNEL_BASE') is not None:
            kernel['firmware_blocks'] = (end - fw['KERNEL_BASE'] + size_block - 1) // size_block
            if kernel['firmware_blocks'] != kernel_blocks:
                problems.append(f'the firmware would load {kernel["firmware_blocks"]} blocks of a {kernel_blocks}-block kernel')
        if fw.get('KERNEL_BLOCK') != kernel_at:
            problems.append(f'mkfs.py puts the kernel at block {kernel_at}, the firmware reads block {fw.get("KERNEL_BLOCK")}')

        # The three system blocks.
        records_end = (max(by_index) + 1) * entry_size if by_index else 0
        blocks[fs['SB_BLOCK']] = {'n': fs['SB_BLOCK'], 'owner': 'super', 'used': 12, 'head': sb[:HEAD].hex(),
                                  'end': end_of(sb, 12), 'tex': picture(sb, lambda byte: 'M' if byte < 12 else 'S')}
        blocks[fs['ENTRY_BLOCK']] = {'n': fs['ENTRY_BLOCK'], 'owner': 'table', 'used': len(entries) * entry_size,
                                     'head': table[:HEAD].hex(), 'end': end_of(table, records_end),
                                     'tex': picture(table, lambda byte: 'R' if (byte // entry_size) in by_index else 'E')}
        blocks[fs['BITMAP_BLOCK']] = {'n': fs['BITMAP_BLOCK'], 'owner': 'bitmap', 'used': count // 8, 'head': bm[:HEAD].hex(),
                                      'end': end_of(bm, count // 8), 'tex': picture(bm, lambda byte: 'B' if byte < count // 8 else 'S')}

        # Blocks the bitmap marks that nothing above owns, and owned blocks it does not mark.
        set_bits = set(bits)
        for b in sorted(set_bits - set(owner)):
            data = block(b)
            problems.append(f'block {b} is marked used but nothing owns it')
            blocks[b] = {'n': b, 'owner': None, 'used': 0, 'head': data[:HEAD].hex(), 'end': end_of(data, 0),
                         'tex': picture(data, lambda byte: 'S')}
        for b in sorted(set(owner) - set_bits):
            problems.append(f'block {b} ({owner[b]}) is used but not marked in the bitmap')

    return {
        'title': 'build/disk.img の中、ブロックごと',
        'date': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
        'sources': trace.build_info(args.build, trace.load_programs(args.build))['sources'],
        'image': {'path': 'build/disk.img', 'bytes': stat.st_size, 'host_bytes': stat.st_blocks * 512,
                  'built': datetime.datetime.fromtimestamp(stat.st_mtime).astimezone().isoformat(timespec='seconds')},
        'geometry': {k: fs[k] for k in ('MAGIC', 'VERSION', 'BLOCK_SIZE', 'BLOCK_COUNT', 'PAYLOAD', 'ENTRY_SIZE', 'NAME_MAX',
                                        'MAX_FILES', 'SB_BLOCK', 'ENTRY_BLOCK', 'BITMAP_BLOCK', 'DATA_START')} | {'FLAG_DIR': flag_dir, 'TEXEL': TEXEL},
        'superblock': superblock,
        'entries': entries,
        'free_records_with_bytes': dirty,
        'bitmap': bitmap,
        'kernel': kernel,
        'blocks': [blocks[b] for b in sorted(blocks)],
        'problems': problems,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--build', type=Path, default=ROOT / 'build')
    args = parser.parse_args()
    out = HERE / 'data'
    out.mkdir(parents=True, exist_ok=True)
    disk = record(args)
    (out / 'disk.json').write_text(json.dumps(disk, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    used = sum(1 for b in disk['blocks'])
    print(f'wrote {out / "disk.json"}: {len(disk["entries"])} records, {used} blocks in use, '
          f'{disk["bitmap"]["count"]} bits set, {len(disk["problems"])} problems')
    for p in disk['problems']:
        print('  ' + p)


if __name__ == '__main__':
    main()
