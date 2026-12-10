"""Records what the chapter 「組み立てと読み込み」 shows: count.mbin built from its pieces, put on a disk, and started.

The code is cut from the commits the root pins (git show, not the working tree), by what the lines say, with
_course/excerpts.py, so the excerpts follow the code when it moves; a marker that no longer matches stops this.

The build is done again here, as qa/runners/build_user_apps.py does it for count (start.masm and count.mln, linked at
0x40000000 with the MBIN header), into build/course-sandbox/learn-build/build/: mlc, myas and mllinker run on every
source the two import, and the log keeps each command. Every object is then read (the LNK3 format of
toolchain/MyLinker/inc/ObjectFormat.h, through MyLinker's tools/objformat.py) and the link is done once more in Python,
step by step as Linker.cpp does it: the objects kept live round by round from __START__, the layout, the symbol table,
each relocation's word before and after. The result has to be mllinker's count.mbin byte for byte, or this stops.

Then tools/mkfs.py makes a disk the way qa/runners/run_system.py does (the build's kernel and programs, count from this
build), the system boots from it under myemu, `count` is typed into the Terminal, and from the Enter key on the
emulator logs every call (until count's first yield) and then every interrupt and switch (until sh has said how count
ended). The two logs follow each other with nothing run between them. Meanwhile, with the guest standing still,
myemu's memory.read reads count's page directory, the table entries the loader wrote and the first words of each page.

The exercises' commands are run here too, as the page shows them, and their output is kept.

    python3 docs/atlas/pages/learn-build/record.py           # about two minutes: builds, runs the system twice
    python3 docs/atlas/pages/learn-build/record.py --raw     # only re-read the kept run (build/course-sandbox/learn-build/run)
"""
from __future__ import annotations

import argparse
import ast
import datetime
import json
import re
import shutil
import struct
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / 'data'
SANDBOX = ROOT / 'build' / 'course-sandbox' / 'learn-build'
BUILD, RUN = SANDBOX / 'build', SANDBOX / 'run'
sys.path.insert(0, str(HERE.parent / '_course'))
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
sys.path.insert(0, str(HERE.parent / 'whole'))
sys.path.insert(0, str(ROOT / 'toolchain' / 'MyLinker' / 'tools'))
sys.path.insert(0, str(ROOT))
sys.dont_write_bytecode = True
from excerpts import cut, pins, show, sources  # noqa: E402
import objformat as OF  # noqa: E402

MYEMU = ROOT / 'runtime' / 'MyEmulator' / 'target' / 'release' / 'myemu'
LIMIT = 4_000_000
USER_DIR = ROOT / 'system' / 'MyOS' / 'user'
ROOTS = [USER_DIR / 'lib' / 'start.masm', USER_DIR / 'apps' / 'count.mln']
PRIVATE = OF.PRIVATE_LABEL_MARK
PAGE = 4096

ASM, LNK, KER, OS_, STD, EMU = 'toolchain/MyAssembler', 'toolchain/MyLinker', 'system/MyKernel', 'system/MyOS', 'toolchain/MyStdLib', 'runtime/MyEmulator'
LINKER = 'src/Linker.cpp'
LOADER = 'src/kernel/loader.unsafe.mln'
EXCERPTS = {
    'build.target': ('', 'qa/runners/build_user_apps.py', [('lines', 'USER_CODE_BASE = "0x40000000"', 'USER_CODE_BASE = "0x40000000"'),
                                                          ('lines', 'def app_target(source: Path, out_dir: Path, gui: bool) -> Target:', '                  base=USER_CODE_BASE, header=True)')], 'py'),
    'build.order': ('', 'qa/runners/build_toolchain.py', [('lines', '    def link_order(self, roots: list) -> list:', '        return [obj for obj in objects if obj.name != "heap_sym.mobj"] + heap')], 'py'),
    'start': ('system/MyOS', 'user/lib/start.masm', [('lines', '; Entry stub linked into every user program', '  syscall')], 'masm'),
    'count.src': ('system/MyOS', 'user/apps/count.mln', [('lines', 'export i32 main() {', '    ulib.println("done");', 2)], 'mln'),
    'asm.movi': (ASM, 'src/parser.c', [('lines', "            // reg, label: load the label's address.", '            return upper;')], 'c'),
    'asm.encode': (ASM, 'src/codeGen.c', [('fn', 'static uint32_t encode_at(CodeGen *cg, AsmInstr *inst, uint32_t pc) {')], 'c'),
    'asm.label': (ASM, 'src/codeGen.c', [('fn', 'uint32_t encodeLabel(LabelMap *labelMap, InstrLabel instr, uint32_t currentPC) {')], 'c'),
    'asm.payload': (ASM, 'src/codeGen.c', [('fn', 'static void emit_payload(CodeGen *cg, const AsmBlock *block, uint8_t *out, uint32_t *at) {')], 'c'),
    'asm.passes': (ASM, 'src/codeGen.c', [('fn', 'static void lay_out_blocks(CodeGen *cg, AsmBlock *head) {')], 'c'),
    'asm.define': (ASM, 'src/codeGen.c', [('fn', 'static void define_label(CodeGen *cg, const AsmBlock *block, uint32_t at) {')], 'c'),
    'asm.public': (ASM, 'src/codeGen.c', [('fn', 'static bool is_public_label(const char *label) {')], 'c'),
    'asm.write': (ASM, 'src/assembler.c', [('lines', '    struct FileHeader hdr = {0};', '    // collected-section chunks')], 'c'),
    'obj.header': (LNK, 'inc/ObjectFormat.h', [('lines', '// "LNK3" (LNK1 + collected sections, see CollectEntry).', 'enum { LINKER_MAGIC = 0x4C4E4B33 };'),
                                               ('lines', 'struct FileHeader {', '};')], 'c'),
    'obj.tables': (LNK, 'inc/ObjectFormat.h', [('lines', 'enum ObjSymbolType {', '};'), ('lines', 'enum ObjRelocType {', '};'),
                                               ('lines', 'struct SymbolEntry {', '};'), ('lines', 'struct RelocEntry {', '};')], 'c'),
    'obj.mbin': (LNK, 'inc/ObjectFormat.h', [('lines', 'struct MbinHeader {', '};')], 'c'),
    'ld.live': (LNK, LINKER, [('fn', 'std::set<std::string> keep_live_objects(std::vector<LoadedObject>& objects,')], 'cpp'),
    'ld.layout': (LNK, LINKER, [('fn', 'uint32_t data_base_address(uint32_t text_base, uint32_t text_size, bool emit_header) {'),
                                ('fn', 'void lay_out_objects(std::vector<LoadedObject>& objects, uint32_t base_addr, bool emit_header,')], 'cpp'),
    'ld.address': (LNK, LINKER, [('lines', 'uint32_t symbol_address(const LoadedObject& obj, const SymbolEntry& sym) {', '    if (sym.section == SECTION_DATA) return obj.data_base_addr + sym.offset;')], 'cpp'),
    'ld.define': (LNK, LINKER, [('lines', '            // Only a needed symbol goes in the table.', '            global_symbol_table[sym.name] = symbol_address(obj, sym);')], 'cpp'),
    'ld.end': (LNK, LINKER, [('lines', '    if (!global_symbol_table.count("_end")) {', '             return false;', 2)], 'cpp'),
    'ld.patch': (LNK, LINKER, [('fn', 'uint32_t patch_word(uint32_t type, uint32_t existing, uint32_t target, uint32_t pc) {')], 'cpp'),
    'ld.apply': (LNK, LINKER, [('lines', '            const bool is_private = is_private_label(sym_name.c_str());', '            uint32_t target_addr = symbol->second;'),
                               ('lines', '            uint8_t* word = &section_bytes[patch_offset];', '            write_be32(word, patch_word(reloc.type, read_be32(word), target_addr, pc));')], 'cpp'),
    'ld.header': (LNK, LINKER, [('lines', '        const uint32_t fields[] = {', '        };')], 'cpp'),
    'ld.passes': (LNK, LINKER, [('lines', '    // Pass 0: Load all files', '    if (!write_output(output_path, objects, layout, emit_header, entry_point)) {')], 'cpp'),
    'mkfs.add': ('', 'tools/mkfs.py', [('lines', '    def add_entry(self, name: str, data: bytes, flags: int, parent_code: int) -> int:', '        return len(self.entries) - 1')], 'py'),
    'mkfs.files': ('', 'qa/runners/run_system.py', [('lines', '    mkfs_cmd = [sys.executable, REPO_ROOT / "tools" / "mkfs.py", disk_img, "--kernel", kernel_bin,', '        mkfs_cmd += ["--file", f"{folder}/{mbin.stem}={mbin}"]')], 'py'),
    'sh.run': ('system/MyOS', 'user/apps/sh.mln', [('lines', 'void run(str name, str arguments) {', '    Result<ProcessExitStatus, ProcessControlError> reaped = process.wait(pid);')], 'mln'),
    'std.spawn': (STD, 'hosted/process.unsafe.mln', [('fn', 'export Result<Pid, SpawnError> spawn_with(str path, str arguments) {')], 'mln'),
    'std.os_call': (STD, 'platform/myos/syscall.masm', [('lines', '; SyscallStatus os_call(i32 service, i32 args, i32 *value_out)', '  mov pc, lr')], 'masm'),
    'os.spawn': (OS_, 'src/proc/syscall.unsafe.mln', [('lines', '    if (service == OsService::PROC_SPAWN) {', '            result = console.spawn_file(Some(caller), g_path.as_str());')], 'mln'),
    'os.open': (OS_, 'src/proc/console.unsafe.mln', [('fn', 'Result<i32, SpawnError> open_executable(str path) {')], 'mln'),
    'os.spawn_file': (OS_, 'src/proc/console.unsafe.mln', [('lines', 'export Result<Pid, SpawnError> spawn_file(Option<Pid> parent, str path) {', '    Pid pid = loader.spawn_from_buffer(parent, image.addr, size)?;')], 'mln'),
    'ld.read': (KER, LOADER, [('fn', 'i32 read_be32(i32 addr) {')], 'mln'),
    'ld.check': (KER, LOADER, [('lines', '    // 2. Read the MBIN header.', '    i32 bss_size    = read_be32(code_ptr + 28);'),
                               ('lines', '    debug.printf("loader: loading MBIN v%d', '                 version, entry_point, text_size, data_size, bss_size);')], 'mln'),
    'ld.map': (KER, LOADER, [('lines', '    i32 code_base = entry_point & 0xFFFFF000;', '        map_segment(pd, data_vaddr, code_ptr + data_offset, data_size, PTE_USER_RW)?;'),
                             ('lines', '    // 3. Allocate the user stack pages (RW, No Execute), zero-filled', '    map_segment(pd, USER_STACK_BASE, 0, USER_STACK_PAGES * 4096, PTE_USER_RW)?;')], 'mln'),
    'ld.segment': (KER, LOADER, [('lines', 'Result<_, LoaderError> map_segment(i32 pd, i32 vaddr_base, i32 src_ptr, i32 size, i32 pte_flags) {', '        Result<_, MmuError> mapped = mmu.map_page(pd, vaddr_base + offset, frame, pte_flags);')], 'mln'),
    'ld.consts': (KER, LOADER, [('lines', 'i32 USER_STACK_PAGES = 4;', 'i32 PTE_USER_RW     = 0x0B;')], 'mln'),
    'mmu.zero': (KER, 'src/mm/mmu.unsafe.mln', [('fn', 'export Option<i32> alloc_page() {')], 'mln'),
    'ld.frame': (KER, LOADER, [('lines', '    i32 KSTACK_BYTES = 16384;', '    thread.publish_user(thread_slot, pid, sp, USER_STACK_TOP, kernel_stack, user_stack);')], 'mln'),
    'k.build': (KER, 'src/arch/irq_frame.unsafe.mln', [('fn', 'i32 build_frame(i32 stack_top, i32 pc, i32 sr, i32 bp, i32 arg0, i32 arg1) {'),
                                                       ('fn', 'export i32 build_user(i32 entry, i32 arg0, i32 arg1, i32 stack_top) {')], 'mln'),
    'emu.call': (EMU, 'src/machine/cpu_exec.rs', [('lines', '            Opcode::Call => {', '            Opcode::Jmp => {', -1)], 'rust'),
    'k.exit': (KER, 'src/kernel/syscall.unsafe.mln', [('lines', '    if (sys_nr == Syscall::EXIT) {', '        outcome.next_sp = scheduler.reschedule(sp);')], 'mln'),
}

# The exercises, as the page shows them; run from the root, in this order (the later ones use what the first built).
MINE = 'build/course-sandbox/learn-build/mine'
EXERCISES = {
    'ex1': f"""python3 qa/runners/build_toolchain.py system/MyOS/user/lib/start.masm system/MyOS/user/apps/count.mln \\
  -o {MINE}/count.mbin --base 0x40000000 --header -j 2 > {MINE}.log
grep -o '^+ [^ ]*' {MINE}.log | sed 's|.*/||' | sort | uniq -c
grep -E '^(Header|Text|Data)' {MINE}.log""",
    'ex2': f"""python3 toolchain/MyLinker/tools/obj_dump.py {MINE}/system/MyOS/user/apps/count.mobj | sed -n '/^Relocations/,/^$/p'""",
    'ex3': f"""python3 - <<'EOF'
import struct
obj = open('{MINE}/system/MyOS/user/apps/count.mobj', 'rb').read()
img = open('{MINE}/count.mbin', 'rb').read()
for at in (0x44, 0x48, 0x54):
    before = struct.unpack('>I', obj[28 + at:32 + at])[0]          # 28: the object's header
    after = struct.unpack('>I', img[36 + 16 + at:40 + 16 + at])[0]  # 36: the MBIN header, 16: start.mobj's text
    print(f'count.mobj +0x{{at:02x}}: 0x{{before:08x}} -> 0x{{after:08x}}')
EOF""",
    'ex4': """python3 -c "
import struct
words = struct.unpack('>9I', open('build/user/count.mbin', 'rb').read()[:36])
names = 'magic version entry text_offset text_size data_offset data_size bss_size sections_offset'.split()
for name, w in zip(names, words): print(f'{name:16} 0x{w:08x} {w}')
\"""",
    'ex5': f"""cd {MINE} && ../../../../toolchain/MyLinker/mllinker --base 0x40000000 --header nosys.mbin \\
  system/MyOS/user/lib/start.mobj system/MyOS/user/apps/count.mobj system/MyOS/user/lib/ulib.unsafe.mobj \\
  toolchain/MyStdLib/platform/myos/syscall.mobj 2>&1; echo "exit $?\"""",
    'ex6': 'python3 docs/atlas/pages/learn-build/try.py --start-last',
    'ex7': 'python3 docs/atlas/pages/learn-build/try.py --no-header',
}


def rel(p) -> str:
    return str(p).replace(str(ROOT) + '/', '')


# ---- the build ----

def build():
    """count as build_user_apps.py builds it, under BUILD; the log, the objects in link order, and the image."""
    from qa.runners.build_toolchain import Builder, Target, collect_root_sources
    from qa.runners.build_user_apps import USER_CODE_BASE
    if BUILD.exists():
        shutil.rmtree(BUILD)
    BUILD.mkdir(parents=True)
    with open(BUILD / 'build.log', 'w', encoding='utf-8') as log:
        builder = Builder(BUILD / 'obj', out=log, jobs=2)
        builder.build([Target(roots=ROOTS, out=BUILD / 'count.mbin', base=USER_CODE_BASE, header=True)])
    found, _ = collect_root_sources(ROOTS, [], False)
    order = builder.link_order(found)
    units = {u.out_mobj: u for u in builder.units.values()}
    text = (BUILD / 'build.log').read_text(encoding='utf-8')
    commands = [rel(line[2:]).replace(rel(BUILD) + '/', '') for line in text.splitlines() if line.startswith('+ ')]
    out = []
    for obj in order:
        u = units[obj]
        masm = u.out_masm if u.kind == 'ml' else u.src
        deps = [rel(d) for d in u.deps]
        out.append({'src': rel(u.src), 'kind': 'mln' if u.kind == 'ml' else 'masm', 'masm_lines': len(masm.read_text(encoding='utf-8').splitlines()),
                    'obj': rel(obj).replace(rel(BUILD) + '/obj/', ''), 'path': str(obj), 'masm': str(masm), 'deps': deps})
    summary = next(line for line in text.splitlines() if ' sources built' in line)
    return {'units': out, 'commands': commands, 'summary': summary, 'image': BUILD / 'count.mbin',
            'no_tokens': text.count('No tokens found.')}


def read_object(path: Path) -> dict:
    """An LNK3 object, as Linker.cpp's load_object_file reads it."""
    buf = path.read_bytes()
    magic, text_size, data_size, nsym, nrel, ncol, colsize = OF.FILE_HEADER.unpack_from(buf, 0)
    if magic != OF.LINKER_MAGIC:
        raise SystemExit(f'{path}: not LNK3')
    off = OF.FILE_HEADER.size
    text = buf[off:off + text_size]; off += text_size
    data = buf[off:off + data_size]; off += data_size
    blob = buf[off:off + colsize]; off += colsize
    parts = [['header', 0, OF.FILE_HEADER.size], ['text', OF.FILE_HEADER.size, text_size], ['data', OF.FILE_HEADER.size + text_size, data_size]]
    syms, rels = [], []
    at = off
    for _ in range(nsym):
        name, typ, sec, o = OF.SYMBOL_ENTRY.unpack_from(buf, off)
        syms.append({'name': OF.cstring(name), 'type': typ, 'section': sec, 'offset': o}); off += OF.SYMBOL_ENTRY.size
    parts.append(['symbols', at, off - at]); at = off
    for _ in range(nrel):
        o, name, typ, sec = OF.RELOC_ENTRY.unpack_from(buf, off)
        rels.append({'offset': o, 'symbol': OF.cstring(name), 'type': typ, 'section': sec}); off += OF.RELOC_ENTRY.size
    parts.append(['relocs', at, off - at]); at = off
    cols = []
    for _ in range(ncol):
        name, o, size = OF.COLLECT_ENTRY.unpack_from(buf, off)
        cols.append({'name': OF.cstring(name), 'offset': o, 'size': size}); off += OF.COLLECT_ENTRY.size
    if blob or cols:
        raise SystemExit(f'{path}: has collected sections; this chapter does not draw them')
    debug = OF.read_debug_trailer(buf, off)
    parts.append(['debug', off, len(buf) - off])
    return {'bytes': len(buf), 'text': text, 'data': data, 'symbols': syms, 'relocs': rels, 'parts': parts,
            'funcs': [[o, n] for o, n, _f in (debug[0] if debug else [])]}


def be32(b: bytes, at: int) -> int:
    return struct.unpack_from('>I', b, at)[0]


def patch_word(typ, existing, target, pc):
    """Linker.cpp's patch_word."""
    if typ == OF.RELOC_WORD32:
        return target
    if typ == OF.RELOC_RELATIVE:
        return (existing & 0xFC000000) | ((target - pc) & 0x03FFFFFF)
    if typ == OF.RELOC_ABSOLUTE:
        return (existing & 0xFFE00000) | (target & 0x001FFFFF)
    if typ == OF.RELOC_HI21:
        return (existing & 0xFFE00000) | ((target >> 11) & 0x001FFFFF)
    if typ == OF.RELOC_LO11:
        return (existing & 0xFFE00000) | (target & 0x7FF)
    raise SystemExit(f'relocation type {typ}')


def link(units, objs, base=0x40000000):
    """The link of Linker.cpp, step by step, kept for the figures; checked against mllinker's image by the caller."""
    D, S = OF.SYMBOL_DEFINED, OF.SYMBOL_SHARED
    names = [Path(u['obj']).name for u in units]
    # keep_live_objects: a round activates the objects that define a needed name, then needs what they refer to
    needed, active, rounds = {'__START__'}, [False] * len(objs), []
    changed = True
    while changed:
        changed, lit, wanted = False, [], []
        for i, o in enumerate(objs):
            if active[i]:
                continue
            for s in o['symbols']:
                if s['type'] in (D, S) and s['name'] in needed:
                    active[i] = changed = True
                    lit.append([names[i], s['name']])
                    break
        for i, o in enumerate(objs):
            if not active[i]:
                continue
            for r in o['relocs']:
                if PRIVATE in r['symbol'] or r['symbol'] in needed:
                    continue
                needed.add(r['symbol'])
                changed = True
                wanted.append([names[i], r['symbol']])
        rounds.append({'live': lit, 'need': wanted})
    live = [i for i in range(len(objs)) if active[i]]
    # lay_out_objects: text in link order from base, data on the next page
    text_size = sum(len(objs[i]['text']) for i in live)
    data_size = sum(len(objs[i]['data']) for i in live)
    data_base = (base + text_size + PAGE - 1) & ~(PAGE - 1)
    at_t, at_d, pieces = base, data_base, []
    for i in live:
        o = objs[i]
        o['text_at'], o['data_at'] = at_t, at_d
        pieces.append({'name': names[i], 'text_at': at_t, 'text': len(o['text']), 'data_at': at_d, 'data': len(o['data'])})
        at_t += len(o['text']); at_d += len(o['data'])
    # lay_out_collected_sections: none here, so the directory is a lone zero row after the data
    data_end = data_base + data_size
    directory = bytes(12)
    table = {'__sections': data_end}
    data_size += len(directory)

    def address(o, s):
        return (o['text_at'] if s['section'] == OF.SECTION_TEXT else o['data_at']) + s['offset']
    for i in live:
        o = objs[i]
        for s in o['symbols']:
            if s['type'] != D or PRIVATE in s['name'] or s['name'] not in needed:
                continue
            if s['name'] in table:
                raise SystemExit(f'duplicate {s["name"]}')
            table[s['name']] = address(o, s)
    table.setdefault('_end', data_base + data_size)
    missing = sorted(n for n in needed if n not in table)
    if missing:
        raise SystemExit(f'undefined: {missing}')
    # apply_relocations
    patches = []
    for i in live:
        o = objs[i]
        own = {s['name']: address(o, s) for s in o['symbols'] if s['type'] == D and PRIVATE in s['name']}
        o['text_out'], o['data_out'] = bytearray(o['text']), bytearray(o['data'])
        for r in o['relocs']:
            private = PRIVATE in r['symbol']
            target = (own if private else table)[r['symbol']]
            sec = o['data_out'] if r['section'] == OF.SECTION_DATA else o['text_out']
            pc = o['text_at'] + r['offset']
            before = be32(sec, r['offset'])
            after = patch_word(r['type'], before, target, pc)
            struct.pack_into('>I', sec, r['offset'], after)
            where = (o['data_at'] if r['section'] == OF.SECTION_DATA else o['text_at']) + r['offset']
            patches.append({'obj': names[i], 'offset': r['offset'], 'at': where, 'section': r['section'], 'type': OF.RELOC_TYPE_NAMES[r['type']],
                            'symbol': r['symbol'], 'private': private, 'target': target, 'before': before, 'after': after})
    entry = table['__START__']
    header = [OF_MBIN_MAGIC, 2, entry, 36, text_size, 36 + text_size, data_size, 0, 0]
    image = struct.pack('>9I', *header) + b''.join(bytes(objs[i]['text_out']) for i in live) + b''.join(bytes(objs[i]['data_out']) for i in live) + directory
    return {'rounds': rounds, 'live': [names[i] for i in live], 'dropped': [names[i] for i in range(len(objs)) if not active[i]],
            'needed': sorted(needed), 'pieces': pieces, 'text_base': base, 'text_size': text_size, 'data_base': data_base,
            'data_size': data_size, 'directory_at': data_end, 'end': table['_end'], 'table': sorted(([v, k] for k, v in table.items())),
            'patches': patches, 'header': header, 'image': image}


OF_MBIN_MAGIC = 0x4D42494E
R_BACK_CHECK = True   # the text of 9 節 says sh had not run an instruction of its own when the timer came


def functions(units, objs, model, image):
    """Every function in the image, [name, object, address, bytes, reached], and which of them a run can reach from
    __START__ through its calls (a CALL's target is pc + its 26-bit offset; nothing here takes a function's address)."""
    out = []
    live = {p['name'] for p in model['pieces']}
    for u, o in zip(units, objs):
        name = Path(u['obj']).name
        if name not in live:
            continue
        starts = sorted({(f[0], f[1]) for f in o['funcs']} | {(s['offset'], s['name']) for s in o['symbols']
                        if s['type'] == OF.SYMBOL_DEFINED and s['section'] == OF.SECTION_TEXT and PRIVATE not in s['name']})
        starts = sorted({off: n for off, n in starts}.items())
        for k, (off, n) in enumerate(starts):
            end = starts[k + 1][0] if k + 1 < len(starts) else len(o['text'])
            out.append([n, name, o['text_at'] + off, end - off, False])
    by_addr = {f[2]: f for f in out}
    todo, seen = [by_addr[model['text_base']]], set()
    while todo:
        f = todo.pop()
        if f[2] in seen:
            continue
        seen.add(f[2])
        f[4] = True
        for pc in range(f[2], f[2] + f[3], 4):
            w = be32(image, 36 + pc - model['text_base'])
            if w >> 26 == 0x1B:
                off = w & 0x3FFFFFF
                target = (pc + (off - (1 << 26) if off & (1 << 25) else off)) & 0xFFFFFFFF
                if target not in by_addr:
                    raise SystemExit(f'a call at {pc:#x} lands inside a function ({target:#x})')
                todo.append(by_addr[target])
    return out


NO_OPERAND = {'ei', 'di', 'iret', 'wfi', 'syscall', 'halt', 'debug'}
OFFSET26 = {'jmp', 'jz', 'jnz', 'jg', 'jl', 'ja', 'jb', 'call'}
REG_IMM = {'movi', 'movis', 'lui', 'addis', 'in', 'out'}
REG_ONE = {'push', 'pop'}
REGS = ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'pc', 'sp', 'bp', 'sr', 'lr']


def disasm(w: int) -> str:
    """One word as the assembler would have written it (instructions.c's names, parser.c's operand shapes)."""
    name = OPS.get(w >> 26, f'op{w >> 26}')
    r1, r2 = REGS[(w >> 21) & 31] if (w >> 21) & 31 < len(REGS) else (w >> 21) & 31, REGS[(w >> 16) & 31] if (w >> 16) & 31 < len(REGS) else (w >> 16) & 31
    if name in NO_OPERAND:
        return name
    if name in OFFSET26:
        off = w & 0x3FFFFFF
        return f'{name} {off - (1 << 26) if off & (1 << 25) else off:+#x}'
    if name in REG_IMM:
        imm = w & 0x1FFFFF
        return f'{name} {r1}, {imm - (1 << 21) if imm & (1 << 20) else imm}'
    if name in REG_ONE:
        return f'{name} {r1}'
    return f'{name} {r1}, {r2}'


def start_last(units, objs):
    """The link of やってみる 4 (start.mobj last), done here too: where the entry lands, where the loader then puts
    the text, and the word the CPU meets at the entry."""
    order = [i for i, u in enumerate(units) if not u['obj'].endswith('start.mobj')] + [i for i, u in enumerate(units) if u['obj'].endswith('start.mobj')]
    model = link([units[i] for i in order], [objs[i] for i in order])
    entry = model['header'][2]
    base = entry & 0xFFFFF000
    off = entry - base                      # the text's offset in the file the CPU reads at the entry
    word = be32(model['image'], 36 + off)
    owner = next(p['name'] for p in model['pieces'] if p['text_at'] - model['text_base'] <= off < p['text_at'] - model['text_base'] + p['text'])
    # put the objects back as the chapter's own link has them (link() records the layout on them)
    link(units, objs)
    return {'entry': entry, 'base': base, 'offset': off, 'word': word, 'asm': disasm(word), 'in': owner}


# ---- count.masm, word by word ----

OPS = None


def isa():
    global OPS
    text = show(REPOS, ASM, 'src/instructions.c')
    OPS = {int(code, 16): name for name, code in re.findall(r'\{"(\w+)",\s*(0x[0-9A-Fa-f]+)\}', text)}
    return OPS


def masm_words(path: Path, obj: dict, linked: bytes, text_at_in_image: int):
    """The instructions of count.masm in order, a word each (`movi rX, label` is two: lui and addis), checked against
    the object's words: [offset, word in the object, word in the image, the line, kind, operand]."""
    lines = path.read_text(encoding='utf-8').splitlines()
    out, in_data = [], False
    reg = re.compile(r'^(r[0-7]|pc|sp|bp|sr|lr)$')
    for line in lines:
        s = line.split(';', 1)[0].strip()
        if not s or s.startswith(('import', 'export')) or s.endswith(':'):
            continue
        if s == '.data':
            in_data = True
            continue
        if s == '.text':
            in_data = False
            continue
        if s.startswith('.') or in_data:
            continue
        mn, _, rest = s.partition(' ')
        args = [a.strip() for a in rest.split(',')] if rest.strip() else []
        if mn in ('movi', 'mov') and len(args) == 2 and not reg.match(args[1]) and not re.match(r'^-?(0x[0-9a-fA-F]+|\d+)$', args[1]):
            out.append([f'lui {args[0]}, {args[1]}', 'hi', args[1]])
            out.append([f'addis {args[0]}, {args[1]}', 'lo', args[1]])
        elif mn in ('call', 'jmp', 'jz', 'jnz', 'jg', 'jl', 'ja', 'jb') and len(args) == 1 and not re.match(r'^-?\d', args[0]):
            out.append([f'{mn} {args[0]}', 'jump', args[0]])
        else:
            out.append([re.sub(r'\s+', ' ', s), '', None])
    if len(out) * 4 != len(obj['text']):
        raise SystemExit(f'count.masm has {len(out)} instructions, count.mobj {len(obj["text"]) // 4} words')
    holes = {r['offset']: r for r in obj['relocs'] if r['section'] == OF.SECTION_TEXT}
    words = []
    for n, (asm, kind, arg) in enumerate(out):
        at = n * 4
        w, w2 = be32(obj['text'], at), be32(linked, text_at_in_image + at)
        if OPS[w >> 26] != asm.split()[0]:
            raise SystemExit(f'+{at:#x}: {asm!r} but the word is {OPS[w >> 26]}')
        if kind == 'jump':
            kind = 'call' if at in holes else 'local'
        if kind in ('hi', 'lo', 'call') and at not in holes:
            raise SystemExit(f'+{at:#x} {asm}: no relocation')
        words.append([at, w, w2, asm, kind, arg])
    return words


# ---- the disk ----

def make_disk(image: Path) -> dict:
    """tools/mkfs.py as qa/runners/run_system.py runs it, with count from this build; then count's record and block."""
    from qa.runners.build_user_apps import gui_app_name, gui_app_sources
    if RUN.exists():
        shutil.rmtree(RUN)
    RUN.mkdir(parents=True)
    build = ROOT / 'build'
    for p in [*build.glob('*_linked.mbin*'), *(build / 'user').glob('*.mbin*')]:
        t = RUN / p.relative_to(build)
        t.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, t)
    shutil.copy2(image, RUN / 'user' / 'count.mbin')
    gui = {gui_app_name(p) for p in gui_app_sources()}
    run_system = (ROOT / 'qa' / 'runners' / 'run_system.py').read_text(encoding='utf-8')
    texts = re.search(r'mkfs_cmd \+= \[\n(.*?)\n    \]', run_system, re.S).group(1)
    texts = ast.literal_eval('[' + texts + ']')   # the two --text files of run_system.py, as it writes them
    cmd = [sys.executable, str(ROOT / 'tools' / 'mkfs.py'), str(RUN / 'disk.img'), '--kernel', str(RUN / 'kernel_linked.mbin'), '--dir', 'bin', '--dir', 'apps']
    for m in sorted((RUN / 'user').glob('*.mbin')):
        cmd += ['--file', f'{"apps" if m.stem in gui else "bin"}/{m.stem}={m}']
    cmd += texts
    said = subprocess.run(cmd, check=True, capture_output=True, text=True).stdout.strip()
    with open(RUN / 'disk.img', 'rb') as f:
        f.seek(1 * 65536)
        table = f.read(65536)
        rows = []
        for i in range(2048):
            name, first, size, flags, parent = struct.unpack_from('>16sIIII', table, i * 32)
            if first:
                rows.append([i, name.rstrip(b'\0').decode(), first, size, flags, parent])
        me = next(r for r in rows if r[1] == 'count')
        f.seek(me[2] * 65536)
        block = f.read(65536)
    if block[4:4 + me[3]] != image.read_bytes() or be32(block, 0) != 0 or any(block[4 + me[3]:]):
        raise SystemExit('count is not whole in its block')
    with open(ROOT / 'build' / 'disk.img', 'rb') as f:
        f.seek(65536)
        same = f.read(65536) == table
    return {'said': rel(said), 'rows': rows, 'entry': me, 'next': be32(block, 0), 'same_table_as_build': same,
            'cmd': ['python3'] + [rel(c) for c in cmd[1:]]}


# ---- the run ----

def drive(spaces_known=None):
    """Boots on RUN/disk.img, types count, traces from the Enter key: every call until count's first yield, then
    interrupts and switches until sh asks for the next line. Leaves trace-start.json, trace-life.json, meta.json."""
    sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
    from mydomtester import MyOS, expect  # noqa: E402
    from myprofiler import session, trace  # noqa: E402
    programs = trace.load_programs(RUN)
    flags = [*session.emulator_arguments(RUN, RUN / 'profile.json'), '--timer-interval', str(trace.TIMER_INTERVAL_US)]
    meta = {'command': 'count'}
    started = time.monotonic()

    def mem(os, addr, n):
        return bytes.fromhex(os._request('memory.read', {'address': addr, 'length': n})['hex'])

    def word(os, addr):
        return be32(mem(os, addr, 4), 0)

    with MyOS.launch(RUN / 'firmware_linked.mbin', disk=RUN / 'disk.img', myemu_path=MYEMU, extra_args=flags) as os:
        term = os.get_by_test_id('terminal')
        expect(term).to_be_visible()

        def text():
            n = term.snapshot()
            return n.value or n.text
        end = time.monotonic() + 30
        while '$ ' not in text():
            if time.monotonic() > end:
                raise SystemExit('the Terminal never showed its prompt')
        expect(os.get_by_role('window', name='Editor')).to_be_visible()
        os.raise_window('Terminal')
        term.click()
        os._type('count')
        while '$ count' not in text():
            pass
        logged = len(os._log)
        known = {}

        def follow(since, want):
            """Runs the guest a frame at a time until want(events, spaces) says so; returns the event count."""
            for _ in range(3000):
                got = os._request('trace.read', {'since': since})
                for s in got.get('spaces') or []:
                    known.setdefault(s['space'], trace.identify(s, programs))
                evs = got.get('events') or []
                hit = want(evs)
                since += len(evs)
                if hit:
                    return since
                os._request('screen.next_frame', {}, timeout=60)
            raise SystemExit('the run never got there')

        def count_space():
            return next((s for s, n in known.items() if n == 'count'), None)

        os._request('trace.start', {'all': True, 'interrupts': True, 'limit': LIMIT})
        os._press('enter')
        follow(0, lambda evs: any(e['kind'] == 'irq' and e.get('syscall') == 8 and e['space'] == count_space() for e in evs))
        stop = os._request('trace.stop', {})
        if stop.get('truncated'):
            raise SystemExit(f'the trace was cut at {LIMIT:,} events')
        os._request('trace.write', {'path': str(RUN / 'trace-start.json')}, timeout=300)
        # count stands still now (so does everything): its page directory, the entries the loader wrote, the pages
        pd = count_space()
        pde_t, pde_s = word(os, pd + (0x40000000 >> 22) * 4), word(os, pd + (0x7FFFC000 >> 22) * 4)
        pt_t, pt_s = pde_t & ~0xFFF, pde_s & ~0xFFF
        ptes_t = [word(os, pt_t + ((0x40000000 >> 12) & 0x3FF) * 4 + 4 * k) for k in range(4)]
        ptes_s = [word(os, pt_s + ((0x7FFFC000 >> 12) & 0x3FF) * 4 + 4 * k) for k in range(4)]
        heads = [mem(os, p & ~0xFFF, 16).hex() for p in ptes_t[:3] if p & 1]
        stack = mem(os, (ptes_s[3] & ~0xFFF) + 0xFC0, 64).hex()
        whole = mem(os, pd, PAGE)
        valid_pd = sum(1 for k in range(1024) if be32(whole, 4 * k) & 1)
        meta['memory'] = {'pd': pd, 'pde_text': pde_t, 'pde_stack': pde_s, 'ptes_text': ptes_t, 'ptes_stack': ptes_s, 'heads': heads,
                          'stack_top': stack, 'pd_valid': valid_pd}
        # then only interrupts and switches, until count has exited and sh reads its next line
        os._request('trace.start', {'all': False, 'interrupts': True, 'limit': LIMIT})
        sh = next((s for s, n in known.items() if n == 'sh'), None)
        state = {'exit': False}

        def done(evs):
            for e in evs:
                if e['kind'] == 'irq' and e.get('syscall') == 1 and e['space'] == pd:
                    state['exit'] = True
                if state['exit'] and e['kind'] == 'irq' and e.get('syscall') == 2 and e['space'] == sh:
                    return True
            return False
        follow(0, done)
        stop = os._request('trace.stop', {})
        if stop.get('truncated'):
            raise SystemExit(f'the trace was cut at {LIMIT:,} events')
        os._request('trace.write', {'path': str(RUN / 'trace-life.json')}, timeout=300)
        meta['log'] = [line.rstrip('\n') for line in os._log[logged:] if not line.startswith('[myemu]')]
        meta['terminal'] = text()
    meta['seconds'] = round(time.monotonic() - started)
    meta['date'] = datetime.datetime.now().astimezone().isoformat(timespec='seconds')
    (RUN / 'meta.json').write_text(json.dumps(meta, ensure_ascii=False), encoding='utf-8')
    (RUN / 'disk.img').unlink(missing_ok=True)
    return meta


def follow_run(meta):
    """What the figures and the text take from the two logs."""
    from myprofiler import trace  # noqa: E402
    import record_films  # noqa: E402
    programs = trace.load_programs(RUN)
    raw1 = json.loads((RUN / 'trace-start.json').read_text(encoding='utf-8'))
    raw2 = json.loads((RUN / 'trace-life.json').read_text(encoding='utf-8'))
    ev1, labels1, spaces1 = record_films.named(raw1, programs)
    ev2, labels2, spaces2 = record_films.named(raw2, programs)
    if raw2['started']['retired'] < raw1['events'][-1]['retired']:
        raise SystemExit('the two logs overlap')
    gap = raw2['started']['retired'] - (raw1['started']['retired'])   # the second log's instruction 0, counted from the Enter key
    thread = lambda prog, evs: {e['t'] for e in evs if e['p'] == prog and e['k'] in ('enter', 'exit', 'irq')}
    sh_t, = thread('sh', ev1)
    count_t, = thread('count', ev1)
    first = lambda pred, evs=ev1: next(n for n, e in enumerate(evs) if pred(e))
    n_spawn = first(lambda e: e['k'] == 'irq' and e.get('service') == 'PROC_SPAWN')
    n_back = next(n for n in range(n_spawn + 1, len(ev1)) if ev1[n]['k'] == 'enter' and ev1[n].get('f') == 'irq_resume')
    base = ev1[n_spawn]['i']
    calls = record_films.calls_in(ev1, n_spawn, n_back, base)
    top = lambda name, k=0: [c for c in calls if c[0] == name][k]
    ld = top('loader.spawn_from_buffer')
    kids = [c for c in calls if c[1] == ld[1] + 1 and ld[2] <= c[2] and c[3] <= ld[3]]
    inside = lambda c, name: [x for x in calls if x[0] == name and c[2] <= x[2] and x[3] <= c[3]]
    segs = [c for c in kids if c[0] == 'loader.map_segment']
    seg = []
    for c, what in zip(segs, ('text', 'data', 'stack')):
        seg.append({'what': what, 'a': c[2], 'b': c[3], 'zero': [[x[2], x[3]] for x in inside(c, 'mmu.alloc_page')],
                    'copy': [[x[2], x[3]] for x in inside(c, 'mem.copy_words')], 'map': [[x[2], x[3]] for x in inside(c, 'mmu.map_page')]})
    phases = lambda names, within: [[c[0], c[2], c[3]] for c in calls if c[0] in names and within[2] <= c[2] and c[3] <= within[3] and c[1] == within[1] + 1]
    spawn_file = top('console.spawn_file')
    handle = top('process_syscall.handle')
    reads = [c for c in kids if c[0] == 'loader.read_be32']
    loader = {
        'a': ld[2], 'b': ld[3],
        'steps': [[c[0], c[2], c[3]] for c in kids if c[0] not in ('loader.read_be32', 'loader.map_segment', 'loader.align_up_4k')],
        'reads': [[c[2], c[3]] for c in reads], 'segments': seg,
        'zero_all': sum(x[3] - x[2] for x in inside(ld, 'mmu.alloc_page')), 'copy_all': sum(x[3] - x[2] for x in inside(ld, 'mem.copy_words')),
        'zeroed': len(inside(ld, 'mmu.alloc_page')), 'frames': len(inside(ld, 'frames.alloc')),
        # the zeroed pages that became tables (a directory, and one per 4 MiB the segments reach) and the rest
        'zeroed_tables': len(inside(top('mmu.create_page_directory'), 'mmu.alloc_page')) + sum(len(inside(m, 'mmu.alloc_page')) for m in inside(ld, 'mmu.map_page')),
        'kernel_pd': [top('mmu.setup_identity_kernel_mapping')[2], top('mmu.setup_identity_kernel_mapping')[3]],
        'kernel_pdes': len(inside(top('mmu.setup_identity_kernel_mapping'), 'mem.write_word')),
        'new_pd': [top('mmu.create_page_directory')[2], top('mmu.create_page_directory')[3]],
        'printf': next([c[2], c[3]] for c in kids if c[0] == 'debug.printf'),
    }
    # around the syscall: the key, sh's reads, the parse, the switch, count's first instructions
    n_sh = first(lambda e: e['k'] == 'switch' and e['t'] == sh_t)
    n_comp = first(lambda e: e['k'] == 'switch' and e['t'] == 0)
    comp = record_films.calls_in(ev1, n_comp, n_sh, 0, keep=lambda n: ev1[n]['t'] == 0)
    one = lambda name: next(([c[2], c[3]] for c in comp if c[0] == name), None)
    n_key = first(lambda e: e['k'] == 'irq')
    key = {'irq': ev1[n_key]['i'], 'cause': ev1[n_key].get('cause'), 'compositor': ev1[n_comp]['i'], 'dispatch': one('dom_widgets.dispatch_key_event'),
           'take_line': one('console.take_line'), 'present': one('compositor.present_frame'),
           'timer': next(e['i'] for e in ev1[n_comp:n_sh] if e['k'] == 'irq'), 'sh': ev1[n_sh]['i']}
    sh_reads = [e['i'] for e in ev1 if e['k'] == 'irq' and e['t'] == sh_t and e.get('syscall') == 'READ']
    n_irq_after = first(lambda e: e['k'] == 'irq' and e['i'] >= ev1[n_back]['i'])
    n_switch = first(lambda e: e['k'] == 'switch' and e['t'] == count_t)
    n_main = first(lambda e: e['k'] == 'enter' and e['p'] == 'count')
    n_write = first(lambda e: e['k'] == 'irq' and e['t'] == count_t and e.get('syscall') == 'WRITE')
    n_yield = first(lambda e: e['k'] == 'irq' and e['t'] == count_t and e.get('syscall') == 'YIELD')
    count_calls = [[e['f'], e['i']] for e in ev1[n_main:n_yield + 1] if e['k'] == 'enter' and e['p'] == 'count']
    resume = next(e['i'] for e in ev1[n_switch:n_main] if e['k'] == 'enter' and e.get('f') == 'irq_resume')
    sh_calls = [[e['f'], e['i']] for e in ev1[n_sh:n_spawn + 1] if e['k'] == 'enter' and e['p'] == 'sh' and e['f'] in
                ('app.run_line', 'app.run', 'process.spawn_with', 'myos_service.call', 'os_call')]
    # the whole life: every syscall count made, how it ended, and sh's answer
    life = Counter()
    for evs in (ev1, ev2):
        for e in evs:
            if e['k'] == 'irq' and e['t'] == count_t and 'syscall' in e:
                life[e.get('service') or e['syscall']] += 1
    exit_raw = next(e for e in raw2['events'] if e['kind'] == 'irq' and e.get('syscall') == 1)
    exit_at = gap + (exit_raw['retired'] - raw2['started']['retired'])
    # sh asks for its next line: its first READ after count's EXIT
    read_raw = next(e for e in raw2['events'] if e['kind'] == 'irq' and e.get('syscall') == 2 and e['thread'] == sh_t and e['retired'] > exit_raw['retired'])
    end_at = gap + (read_raw['retired'] - raw2['started']['retired'])
    owned = 0
    for evs, off in ((ev1, 0), (ev2, gap)):
        cur, last = None, None
        for e in evs:
            if e['k'] == 'switch':
                if cur == count_t and last is not None:
                    owned += e['i'] - last
                cur, last = e['t'], e['i']
    sh_after = Counter(e.get('service') or e['syscall'] for e in ev2 if e['k'] == 'irq' and e['t'] == sh_t and 'syscall' in e)
    term = meta['terminal']
    tail = term[term.rfind('$ count'):]
    pid = int(re.search(r'\[pid (\d+) exited with', tail).group(1))
    # the reschedule that gave count the CPU: the seats it looked at
    n_tick = n_irq_after
    looked = [e['i'] for e in ev1[n_tick:n_switch] if e['k'] == 'enter' and e.get('f') == 'thread.runnable']
    return {
        'threads': {'sh': sh_t, 'count': count_t}, 'labels': labels1, 'key': key,
        'spaces': {name: space for space, name in spaces1.items() if name in ('sh', 'count', 'terminal', 'editor')},
        'sh_first': ev1[n_sh]['i'], 'sh_reads': sh_reads, 'sh_calls': sh_calls,
        'spawn': {'at': base, 'back': ev1[n_back]['i'], 'len': ev1[n_back]['i'] - base + 13,
                  'steps': [[c[0], c[2], c[3]] for c in calls if c[1] == spawn_file[1] + 1 and spawn_file[2] <= c[2] and c[3] <= spawn_file[3]],
                  'around': [[c[0], c[2], c[3]] for c in calls if c[1] == handle[1] + 1 and handle[2] <= c[2] and c[3] <= handle[3]],
                  'spawn_file': [spawn_file[2], spawn_file[3]], 'handle': [handle[2], handle[3]]},
        'loader': loader,
        'after': {'irq': ev1[n_irq_after]['i'], 'cause': ev1[n_irq_after].get('cause'), 'switch': ev1[n_switch]['i'], 'from': ev1[n_switch].get('from'),
                  'resume': resume, 'main': ev1[n_main]['i'], 'write': ev1[n_write]['i'], 'yield': ev1[n_yield]['i'], 'calls': count_calls},
        'pid': pid, 'looked': len(looked),
        'life': {'syscalls': dict(life), 'exit_at': exit_at, 'exit_code': exit_raw.get('arg'), 'owned': owned, 'end': end_at,
                 'sh': dict(sh_after), 'terminal': [line for line in tail.split('\n') if line.strip()]},
        'log': meta['log'], 'memory': meta['memory'], 'date': meta['date'],
    }


# ---- the exercises ----

def exercises():
    out = {}
    if (ROOT / MINE).exists():
        shutil.rmtree(ROOT / MINE)
    (ROOT / f'{MINE}.log').unlink(missing_ok=True)
    for key, sh in EXERCISES.items():
        r = subprocess.run(['bash', '-c', sh], cwd=ROOT, capture_output=True, text=True, timeout=600)
        said = r.stdout + r.stderr
        if key != 'ex5' and r.returncode:
            raise SystemExit(f'{key} failed ({r.returncode}): {said}')
        out[key] = {'sh': sh, 'out': said}
    shutil.rmtree(ROOT / MINE, ignore_errors=True)
    (ROOT / f'{MINE}.log').unlink(missing_ok=True)
    return out


# ---- the facts the text quotes from the code ----

def facts():
    from myprofiler import trace  # noqa: E402
    ld = show(REPOS, KER, LOADER)
    get = lambda pat, text=ld: int(re.search(pat, text).group(1), 0)
    frame = show(REPOS, KER, 'src/arch/irq_frame.unsafe.mln')
    return {
        'USER_STACK_PAGES': get(r'i32 USER_STACK_PAGES = (\d+);'), 'USER_STACK_BASE': get(r'USER_STACK_BASE = (0x[0-9A-Fa-f]+);'),
        'USER_STACK_TOP': get(r'i32 USER_STACK_TOP\s+= (0x[0-9A-Fa-f]+);'), 'USER_HEAP_BASE': get(r'i32 USER_HEAP_BASE\s+= (0x[0-9A-Fa-f]+);'),
        'PTE_USER_RX': get(r'i32 PTE_USER_RX\s+= (0x[0-9A-Fa-f]+);'), 'PTE_USER_RW': get(r'i32 PTE_USER_RW\s+= (0x[0-9A-Fa-f]+);'),
        'KSTACK_BYTES': get(r'i32 KSTACK_BYTES = (\d+);'), 'SR_IE': get(r'const i32 SR_IE = (0x[0-9A-Fa-f]+);', frame),
        'SR_USER': get(r'const i32 SR_USER = (0x[0-9A-Fa-f]+);', frame),
        'frame': {name: int(v) for name, v in re.findall(r'^const i32 (SAVED_\w+|SR_COPY|PC_COPY|ENTRY_\w+|CPU_\w+|FRAME_BYTES) = (\d+);', frame, re.M)},
        'syscall': {n: v for v, n in trace.contract_enum(ROOT / 'contracts/myos/syscall.contract.mln', 'Syscall').items()},
        'service': {n: v for v, n in trace.contract_enum(ROOT / 'contracts/myos/services.contract.mln', 'OsService').items()},
    }


def main():
    global REPOS
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--raw', action='store_true', help='only re-read the kept run in build/course-sandbox/learn-build/run')
    args = ap.parse_args()
    REPOS = pins()
    isa()
    built = build()
    units = built['units']
    objs = [read_object(Path(u['path'])) for u in units]
    made = built['image'].read_bytes()
    model = link(units, objs)
    if model['image'] != made:
        raise SystemExit('the Python link does not give mllinker\'s count.mbin')
    same_as_build = made == (ROOT / 'build' / 'user' / 'count.mbin').read_bytes()
    count_i = next(i for i, u in enumerate(units) if u['src'].endswith('count.mln'))
    count = objs[count_i]
    words = masm_words(Path(units[count_i]['masm']), count, made, 36 + count['text_at'] - model['text_base'])
    labels = [[s['name'].split(PRIVATE)[0], s['offset']] for s in count['symbols'] if s['type'] == OF.SYMBOL_DEFINED and s['section'] == OF.SECTION_TEXT]
    data_words = [[o, be32(count['data'], o), be32(made, 36 + model['text_size'] + o)] for o in range(0, len(count['data']), 4)]
    if args.raw:
        meta = json.loads((RUN / 'meta.json').read_text(encoding='utf-8'))
        disk = json.loads((RUN / 'disk.json').read_text(encoding='utf-8'))
        ex = json.loads((RUN / 'exercises.json').read_text(encoding='utf-8'))
    else:
        disk = make_disk(built['image'])
        (RUN / 'disk.json').write_text(json.dumps(disk), encoding='utf-8')
        meta = drive()
        ex = exercises()
        (RUN / 'exercises.json').write_text(json.dumps(ex, ensure_ascii=False), encoding='utf-8')
    run = follow_run(meta)
    if run['memory']['heads'][0] != made[36:52].hex() or run['memory']['heads'][2] != made[36 + model['text_size']:36 + model['text_size'] + 16].hex():
        raise SystemExit('the pages the loader filled do not start with the words of count.mbin')
    # the Editor's header, for the one program here that has a section directory
    editor = (ROOT / 'build' / 'user' / 'editor.mbin').read_bytes()
    eh = struct.unpack('>9I', editor[:36])
    rows, at = [], eh[8]
    while True:
        name_at, start, size = struct.unpack_from('>III', editor, at)
        if not name_at:
            break
        text_va = eh[2] & ~0xFFF
        data_va = text_va + ((eh[4] + PAGE - 1) & ~(PAGE - 1))
        off = eh[5] + (name_at - data_va)
        rows.append([editor[off:editor.index(b'\0', off)].decode(), start, size])
        at += 12
    # the console programs in /bin, and which of them carry a copy of ulib (their maps name its functions)
    from qa.runners.build_user_apps import gui_app_name, gui_app_sources
    gui = {gui_app_name(p) for p in gui_app_sources()}
    bin_programs = sorted(m.name[:-len('.mbin.map')] for m in (ROOT / 'build' / 'user').glob('*.mbin.map')
                          if (ROOT / 'build' / 'user' / m.name[:-len('.map')]).exists() and m.name[:-len('.mbin.map')] not in gui)
    with_ulib = [p for p in bin_programs if ' ulib_print\n' in (ROOT / 'build' / 'user' / f'{p}.mbin.map').read_text(encoding='utf-8')]
    callees = {}
    for w in words:
        if w[4] == 'call':
            callees[w[5]] = next(v for v, k in model['table'] if k == w[5])
    last = start_last(units, objs)
    said = ex.get('ex6', {}).get('out', '')
    if f'Entry: {last["entry"]:#x}' not in said:
        raise SystemExit(f'try.py --start-last did not link the entry at {last["entry"]:#x}: {said[:300]}')
    if R_BACK_CHECK and run['after']['irq'] != run['spawn']['back'] + 13:
        raise SystemExit('the chapter says sh ran no instruction of its own between PROC_SPAWN and the timer; this run differs')
    out = {
        'title': '組み立てと読み込み：count.mbin ができて動き出すまで',
        'sources': sources(REPOS, '', ASM, LNK, KER, OS_, STD, EMU),
        'code': cut(EXCERPTS, REPOS),
        'build': {k: v for k, v in built.items() if k not in ('image',)} | {'units': [{k: v for k, v in u.items() if k not in ('path', 'masm')} | {
            'bytes': o['bytes'], 'text': len(o['text']), 'data': len(o['data']), 'symbols': len(o['symbols']), 'relocs': len(o['relocs'])}
            for u, o in zip(units, objs)], 'same_as_build': same_as_build},
        'count': {'words': words, 'labels': labels, 'data': data_words, 'parts': count['parts'], 'bytes': count['bytes'],
                  'symbols': [[s['name'], s['type'], s['section'], s['offset']] for s in count['symbols']],
                  'relocs': [[r['offset'], r['symbol'], OF.RELOC_TYPE_NAMES[r['type']], r['section']] for r in count['relocs']],
                  'callees': callees},
        'objects': [{'name': Path(u['obj']).name, 'functions': [[s['name'], s['offset']] for s in o['symbols'] if s['type'] == OF.SYMBOL_DEFINED and PRIVATE not in s['name'] and s['section'] == OF.SECTION_TEXT],
                     'generic': [[f[1], f[0]] for f in o['funcs'] if f[1].startswith('__mlg_')], 'imports': [s['name'] for s in o['symbols'] if s['type'] == OF.SYMBOL_UNDEFINED]}
                    for u, o in zip(units, objs)],
        'link': {k: v for k, v in model.items() if k != 'image'},
        'start_last': last,
        'functions': functions(units, objs, model, made),
        'bin': {'programs': bin_programs, 'with_ulib': with_ulib},
        'mbin': {'size': len(made), 'editor': {'header': list(eh), 'rows': rows}},
        # a symbol and a relocation entry are the same size; the name field is the first part of each
        'format': {'entry': OF.SYMBOL_ENTRY.size, 'name': OF.SYMBOL_ENTRY.size - 12, 'header': OF.FILE_HEADER.size, 'magic': OF.LINKER_MAGIC},
        'disk': disk,
        'run': run,
        'facts': facts(),
        'exercises': ex,
    }
    OUT.mkdir(exist_ok=True)
    (OUT / 'chapter.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f"wrote {OUT / 'chapter.json'} ({(OUT / 'chapter.json').stat().st_size:,} bytes): {len(out['code'])} excerpts, "
          f"{len(model['patches'])} relocations, first instruction of count at {run['after']['main']:,}")


if __name__ == '__main__':
    main()
