#!/usr/bin/env python3
"""Records what MyComputer is made of, for the page 全体の地図 (page/whole).

Every repository at the commit the root pins (the root itself at HEAD), so changes not committed yet stay out, cut
into its folders, its files and the pieces inside each file (functions, types, data: segments.py), with:

- the lines of each, tests and documents left out;
- which file imports which: MyLang and assembly `import … from`, C `#include "…"`, Rust `use crate::` and `mod`,
  Python and JavaScript imports, Java `import`;
- which function calls which function of its own file, by name;
- the map's nodes (docs/atlas) at the code they name, and the flows that pass them;
- from the kernel page's recording (kernel/data/image.json), the bytes each function and each piece of data takes
  in kernel_linked.mbin;
- from the paint page's recording (paint/data/calls.json), the instructions each function ran while one key was
  typed into the Editor, and which function called which.

    python3 docs/atlas/pages/whole/record.py

Writes data/whole.json. The two recordings are read as they are (make atlas-pages records them again); the page
says which commit each came from and how much of it no longer finds its code.
"""
import datetime
import json
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path, PurePosixPath

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT / 'tools' / 'MyAtlas'))
from segments import KIND, pieces_of  # noqa: E402

OUT = HERE / 'data' / 'whole.json'
IMAGE_SOURCES = ('system/MyKernel/', 'system/MyOS/src/', 'toolchain/MyStdLib/', 'system/MyAppFramework/', 'contracts/')   # what kernel_linked.mbin is built from
IMAGE = HERE.parent / 'kernel' / 'data' / 'image.json'
CALLS = HERE.parent / 'paint' / 'data' / 'calls.json'

# What the map's first view is made of. Each part: key, name, group (make / run / see), layer (the map's colours,
# for what runs in the machine), one line on what it is, and the paths it takes: (path, the name its folder gets
# when the part takes more than one). A file goes to the part with the longest path that holds it.
PARTS = [
    ('mlc', 'MyLangCompiler', 'make', None, 'MyLang のコンパイラ mlc。.mln を読み、アセンブリ（.masm）を書く',
     [('toolchain/MyLangCompiler', None)]),
    ('myas', 'MyAssembler', 'make', None, 'アセンブラ myas。.masm を機械語のオブジェクトにする',
     [('toolchain/MyAssembler', None)]),
    ('ld', 'MyLinker', 'make', None, 'リンカ mllinker。オブジェクトをつないで .mbin にする',
     [('toolchain/MyLinker', None)]),
    ('build', '組み立て', 'make', None, 'make build の中身：道具で .mbin を作り、ディスクイメージ（mkfs）に詰めて myemu で起動する',
     [('Makefile', 'make'), ('qa/runners', 'ビルドと起動'), ('tools/mkfs.py', 'ディスク'), ('tools/gen_font.py', 'フォント'),
      ('tools/gen_icons.py', 'アイコン'), ('tools/project_paths.py', 'パス'), ('tools/readme_media.py', 'README')]),
    ('test', 'テスト', 'make', None, 'テストを走らせる mytest（Java）と、テストのビルドにだけ入る土台',
     [('toolchain/MyLangTester', 'mytest'), ('toolchain/MyLangTestKit', 'MyLangTestKit')]),
    ('apps', 'アプリ', 'run', 'app', 'デスクトップのアプリ（Editor・Files・Tasks・Terminal）と、シェルから動かすコマンド',
     [('system/MyOS/src/apps', 'デスクトップのアプリ'), ('system/MyOS/user/apps', 'コマンド'),
      ('system/MyOS/user/lib', 'コマンドの土台')]),
    ('sdk', 'MyAppFramework', 'run', 'lib', 'アプリがリンクする SDK。画面の要求を OS_CALL にして OS へ送る',
     [('system/MyAppFramework', None)]),
    ('os', 'MyOS', 'run', 'os', 'OS のサービス：画面と DOM、ファイル、プロセス、シェル、アプリとの要求のやりとり',
     [('system/MyOS', None)]),
    ('kernel', 'MyKernel', 'run', 'kernel', 'カーネル：スレッドとスケジューラ、メモリとページ表、割り込み、装置',
     [('system/MyKernel', None)]),
    ('std', 'MyStdLib', 'run', 'lib', '標準ライブラリ：入れ物、文字列、Option と Result。どの層にもリンクされる',
     [('toolchain/MyStdLib', None)]),
    ('contracts', '決まり', 'run', 'contract', 'アプリ・OS・カーネルのあいだで渡す型と番号（contracts）',
     [('contracts', None)]),
    ('firmware', 'MyFirmware', 'run', 'emu', '電源を入れると ROM から動き、カーネルを SSD から RAM へ読んで飛ぶ',
     [('system/MyFirmware', None)]),
    ('machine', '機械', 'run', 'emu', 'CPU と装置。Rust のエミュレータ myemu と、Verilog の cpu.v の 2 つ',
     [('runtime/MyEmulator', 'MyEmulator（Rust）'), ('hardware/verilator', 'cpu.v（Verilog）')]),
    ('atlas', 'MyAtlas', 'see', None, 'この地図と文書マップを作る道具。コードと記録に照らして確かめる',
     [('tools/MyAtlas', None)]),
    ('profiler', 'MyProfiler', 'see', None, 'エミュレータの記録を読み、命令がどこで使われたかを数える',
     [('tools/MyProfiler', None)]),
    ('lsp', 'エディタの支え', 'see', None, 'MyLang の言語サーバ、VS Code 拡張、文法から作る構文エンジン',
     [('tools/MyLangServerProtocol', '言語サーバ'), ('tools/vscode-mylang', 'VS Code 拡張'),
      ('toolchain/MySyntaxEngine', 'MySyntaxEngine')]),
]

# Numbers the pictures show, read from the code at the commit the root pins, so a picture says what the code
# says now: name -> (repository, path in it, how to read it). A number that cannot be read is left out and said so.
def enum_count(name):
    def read(text):
        m = re.search(r'typedef enum \{(.*?)\}\s*' + name + r'\s*;', text, re.S)
        if not m:
            return None
        body = re.sub(r'//[^\n]*|/\*.*?\*/', '', m.group(1), flags=re.S)
        return len([x for x in body.split(',') if x.strip()])
    return read


def count(pattern, distinct=False):
    def read(text):
        found = re.findall(pattern, text, re.M)
        return (len(set(found)) if distinct else len(found)) or None
    return read


def value(pattern):
    def read(text):
        m = re.search(pattern, text, re.M)
        return int(m.group(1).replace('_', ''), 0) if m else None
    return read


def list_len(name):
    def read(text):
        m = re.search(name + r'\s*(?::[^=\n]*)?=\s*\[(.*?)\]', text, re.S)
        return len(re.findall(r'"[^"]*"', m.group(1))) if m else None
    return read


def list_values(name):
    def read(text):
        m = re.search(name + r'\s*(?::[^=\n]*)?=\s*\[(.*?)\]', text, re.S)
        return re.findall(r'"([^"]*)"', m.group(1)) if m else None
    return read


def mln_enum(name):
    def read(text):
        m = re.search(r'enum ' + name + r'\s*\{(.*?)\}', text, re.S)
        if not m:
            return None
        body = re.sub(r'//[^\n]*', '', m.group(1))
        return [x.split('=')[0].strip() for x in body.split(',') if x.strip()]
    return read


def markup(text):
    """The first tags of the view a .dom.mln returns, as written (each cut to 64 characters)."""
    lines = text.split('\n')
    at = next((i for i, l in enumerate(lines) if re.search(r'return\s*<Window', l)), None)
    if at is None:
        return None
    out = []
    for l in lines[at:]:
        l = l.strip()
        if l.startswith('return '):
            l = l[len('return '):]
        tag = re.match(r'<(\w+)', l)
        if tag and tag.group(1) not in ('Box',) and '\\t' not in l and '\\n' not in l and not any(o.startswith(f'<{tag.group(1)}') for o in out):
            out.append(l if len(l) <= 64 else l[:62] + '…')
        if len(out) == 4:
            break
    return out


def first_test(text):
    """The first test a .test.mln declares: its pragma and the start of its function."""
    lines = text.split('\n')
    at = next((i for i, l in enumerate(lines) if l.lstrip().startswith('/*@Test')), None)
    return [l.rstrip()[:60] for l in lines[at:at + 6]] if at is not None else None


FACTS = {
    'mlc.tokens': ('toolchain/MyLangCompiler', 'inc/mylang/frontend/lexer.h', enum_count('TokenKind')),
    'mlc.ast': ('toolchain/MyLangCompiler', 'inc/mylang/ast/AST.h', enum_count('ASTNodeType')),
    'mlc.diagnostics': ('toolchain/MyLangCompiler', 'inc/mylang/semantic/diagnostic_codes.h', count(r'\b[EW]\d{4}\b', distinct=True)),
    'myas.mnemonics': ('toolchain/MyAssembler', 'src/instructions.c', count(r'^\s*\{\s*"[a-z0-9]+"')),
    'ld.relocs': ('toolchain/MyLinker', 'inc/ObjectFormat.h', count(r'^\s*RELOC_[A-Z0-9]+\s*=')),
    'disk.block_size': ('', 'tools/mkfs.py', value(r'^BLOCK_SIZE\s*=\s*(\d+)')),
    'disk.blocks': ('', 'tools/mkfs.py', value(r'^BLOCK_COUNT\s*=\s*(\d+)')),
    'disk.kernel_block': ('', 'tools/mkfs.py', value(r'^KERNEL_BLOCK\s*=\s*(\d+)')),
    'disk.max_files': ('', 'tools/mkfs.py', value(r'^MAX_FILES\s*=\s*(\d+)')),
    'test.budget': ('toolchain/MyLangTester', 'src/TestMeta.java', value(r'step\s*=\s*"(\d+)"')),
    'test.mocks': ('toolchain/MyLangTester', 'src/TestRunner.java', value(r'mockTargets\.size\(\)\s*>\s*(\d+)')),
    'lsp.token_types': ('tools/MyLangServerProtocol', 'src/mylang_lsp/features/semantic_tokens.py', list_len('TOKEN_TYPES')),
    'profiler.commands': ('tools/MyProfiler', 'myprofiler/cli.py', count(r'commands\.add_parser\(')),
    'os.gateway_slots': ('system/MyOS', 'src/ipc/gateway.unsafe.mln', value(r'gateway_slots\[(\d+)\]\s*;')),
    'os.event_bindings': ('system/MyOS', 'src/ipc/events.unsafe.mln', value(r'event_bindings\[(\d+)\]\s*;')),
    'os.request_words': ('system/MyOS', 'src/ipc/channel.unsafe.mln', value(r'i32 words\[(\d+)\]\s*;')),
    'fw.kernel_base': ('system/MyFirmware', 'src/fw/main.unsafe.mln', value(r'KERNEL_BASE\s*=\s*(0x[0-9A-Fa-f]+)')),
    'fw.kernel_block': ('system/MyFirmware', 'src/fw/main.unsafe.mln', value(r'KERNEL_BLOCK\s*=\s*(\d+)')),
    'fw.max_kernel_blocks': ('system/MyFirmware', 'src/fw/main.unsafe.mln', value(r'MAX_KERNEL_BLOCKS\s*=\s*(\d+)')),
    'emu.load_address': ('runtime/MyEmulator', 'src/app.rs', value(r'LOAD_ADDRESS: u32 = (0x[0-9A-Fa-f_]+)')),
    'emu.ram': ('runtime/MyEmulator', 'src/constants.rs', value(r'RAM_SIZE: u32 = (0x[0-9A-Fa-f_]+)')),
    'emu.rom': ('runtime/MyEmulator', 'src/constants.rs', value(r'ROM_SIZE: u32 = (0x[0-9A-Fa-f_]+)')),
    'emu.causes': ('runtime/MyEmulator', 'src/constants.rs', count(r'^pub const IRQ_CAUSE_[A-Z_]+: u32 = 1 << \d+')),
    'emu.tick': ('runtime/MyEmulator', 'src/machine/timer.rs', value(r'MIN_INSTRS_PER_TICK\s*:\s*\w+\s*=\s*([\d_]+)')),
    'kernel.max_procs': ('system/MyKernel', 'src/kernel/kernel_config.mln', value(r'MAX_PROCS\s*=\s*(\d+)')),
    'kernel.max_threads': ('system/MyKernel', 'src/kernel/kernel_config.mln', value(r'MAX_THREADS\s*=\s*(\d+)')),
    'kernel.threads_per_proc': ('system/MyKernel', 'src/kernel/kernel_config.mln', value(r'MAX_THREADS_PER_PROC\s*=\s*(\d+)')),
    'kernel.heap': ('system/MyKernel', 'src/kernel/kernel_config.mln', value(r'HEAP_SIZE\s*=\s*(0x[0-9A-Fa-f]+)')),
    'ipc.channels': ('system/MyKernel', 'src/kernel/ipc.unsafe.mln', value(r'CHANNELS_MAX\s*=\s*(\d+)')),
    'ipc.slots': ('system/MyKernel', 'src/kernel/ipc.unsafe.mln', value(r'\bSLOTS\s*=\s*(\d+)')),
    'sdk.handlers': ('system/MyAppFramework', 'src/runtime/runtime.unsafe.mln', value(r'HANDLERS_MAX\s*=\s*(\d+)')),
    'sdk.bindings': ('system/MyAppFramework', 'src/runtime/runtime.unsafe.mln', value(r'BINDINGS_MAX\s*=\s*(\d+)')),
    'sdk.parts': ('system/MyAppFramework', 'src/runtime/runtime.unsafe.mln', value(r'PARTS_MAX\s*=\s*(\d+)')),
    'syscall.names': ('', 'contracts/myos/syscall.contract.mln', mln_enum('Syscall')),
    'lsp.token_names': ('tools/MyLangServerProtocol', 'src/mylang_lsp/features/semantic_tokens.py', list_values('TOKEN_TYPES')),
    'myas.op.add': ('toolchain/MyAssembler', 'src/instructions.c', value(r'\{"add",\s*(0x[0-9A-Fa-f]+)\}')),
    'myas.op.movi': ('toolchain/MyAssembler', 'src/instructions.c', value(r'\{"movi",\s*(0x[0-9A-Fa-f]+)\}')),
    'myas.op.call': ('toolchain/MyAssembler', 'src/instructions.c', value(r'\{"call",\s*(0x[0-9A-Fa-f]+)\}')),
    'sdk.example': ('system/MyOS', 'src/apps/editor.dom.mln', markup),
    'test.example': ('toolchain/MyStdLib', 'tests/annotations_in_image.unsafe.test.mln', first_test),
    'os.services': ('', 'contracts/myos/services.contract.mln', mln_enum('OsService')),
    'sdk.domains': ('', 'contracts/myapp/message.contract.mln', mln_enum('RequestDomain')),
    'sdk.uiops': ('', 'contracts/myapp/ui.contract.mln', mln_enum('UiOp')),
    # what Editor's retitle appends, in order: the title an edit gives an unsaved file
    'editor.retitle': ('system/MyOS', 'src/apps/editor.dom.mln', lambda text: (lambda m: re.findall(r'e\.title\.append\("([^"]*)"\)', m.group(1)) if m else None)(re.search(r'retitle\(\)\s*\{(.*?)\n\}', text, re.S))),
    # what the kernel's interrupt path uses: the frame's words, the device addresses, the timer's period
    'kernel.frame': ('system/MyKernel', 'src/arch/irq_frame.unsafe.mln', lambda text: [[int(o), n, d.strip()] for o, n, d in re.findall(r'^//\s+\+(\d+)\s+(\S+)[ \t]*(.*)$', text, re.M)] or None),
    'kernel.irq_vector': ('system/MyKernel', 'src/arch/irq.unsafe.mln', value(r'IRQ_VECTOR_ADDR\s*=\s*(0x[0-9A-Fa-f]+)')),
    'kernel.irq_cause': ('system/MyKernel', 'src/kernel/irq_dispatch.unsafe.mln', value(r'IRQ_CAUSE_ADDR\s*=\s*(0x[0-9A-Fa-f]+)')),
    'kernel.timer_addr': ('system/MyKernel', 'src/kernel/scheduler.unsafe.mln', value(r'TIMER_ADDR\s*=\s*(0x[0-9A-Fa-f]+)')),
    'kernel.pdbr_addr': ('system/MyKernel', 'src/kernel/scheduler.unsafe.mln', value(r'MMU_PDBR_ADDR\s*=\s*(0x[0-9A-Fa-f]+)')),
    'kernel.ksp_addr': ('system/MyKernel', 'src/kernel/scheduler.unsafe.mln', value(r'KERNEL_SP_ADDR\s*=\s*(0x[0-9A-Fa-f]+)')),
    'kernel.clock_shift': ('system/MyKernel', 'src/kernel/scheduler.unsafe.mln', value(r'CLOCK_SHIFT\s*=\s*(\d+)')),
    'emu.timer_period_us': ('runtime/MyEmulator', 'src/machine/timer.rs', value(r'period: Some\(Duration::from_micros\((\d+)\)\)')),
    # the rewrites the front end runs, in order: the calls in lower_program but its checks and set-up
    'mlc.passes': ('toolchain/MyLangCompiler', 'src/frontend/pipeline/frontend_pipeline.c', lambda text: (lambda m: [f for f in re.findall(r'^\s*(\w+)\(context, program', m.group(1), re.M)
                   if not f.startswith(('ensure_', 'dom_lowering_', 'append_'))] if m else None)(re.search(r'static void lower_program\(.*?\{(.*?)\n\}', text, re.S))),
    'fw.prints': ('system/MyFirmware', 'src/fw/main.unsafe.mln', lambda text: [x.replace('\\n', '') for x in re.findall(r'print_str\("([^"]*)"\)', text)] or None),
    'fw.start': ('system/MyFirmware', 'src/boot/stub.masm', lambda text: [l.rstrip() for l in text.split('\n') if l.strip() and not l.startswith('import')][:4] or None),
    'os.s0_cap': ('system/MyOS', 'src/ipc/gateway.unsafe.mln', value(r'S0_CAP\s*=\s*(\d+)')),
    'ipc.msg_words': ('system/MyKernel', 'src/kernel/ipc.unsafe.mln', value(r'MSG_WORDS\s*=\s*(\d+)')),
    'ipc.slots': ('system/MyKernel', 'src/kernel/ipc.unsafe.mln', value(r'\bSLOTS\s*=\s*(\d+)')),
    'os.s1_cap': ('system/MyOS', 'src/ipc/gateway.unsafe.mln', value(r'S1_CAP\s*=\s*(\d+)')),
    'os.out_cap': ('system/MyOS', 'src/ipc/gateway.unsafe.mln', value(r'OUT_CAP\s*=\s*(\d+)')),
    'os.result_cap': ('system/MyOS', 'src/ipc/gateway.unsafe.mln', value(r'RESULT_CAP\s*=\s*(\d+)')),
    'os.request_names': ('system/MyOS', 'src/ipc/channel.unsafe.mln', mln_enum('RequestWord')),
    'lsp.methods': ('tools/MyLangServerProtocol', 'src/mylang_lsp/protocol/server.py', lambda text: list(dict.fromkeys(re.findall(r'method == "([^"]+)"', text))) or None),
    'syscalls': ('', 'contracts/myos/syscall.contract.mln', lambda text: (lambda m: len([x for x in re.sub(r'//[^\n]*', '', m.group(1)).split(',') if x.strip()]) if m else None)(re.search(r'enum Syscall \{(.*?)\}', text, re.S))),
    # the devices' registers: the first and last address of the device window, and each register's offset in it
    'emu.io_base': ('runtime/MyEmulator', 'src/constants.rs', value(r'^pub const IO_BASE: u32 = (0x[0-9A-Fa-f_]+);')),
    'emu.io_end': ('runtime/MyEmulator', 'src/constants.rs', value(r'^pub const IO_END_INCLUSIVE: u32 = (0x[0-9A-Fa-f_]+);')),
    'emu.io_regs': ('runtime/MyEmulator', 'src/constants.rs', lambda text: {n: int(o or '0', 16) for n, o in re.findall(r'^pub const (\w+)_ADDR: u32 = IO_BASE(?: \+ (0x[0-9A-Fa-f]+))?;', text, re.M)} or None),
    # the interrupt causes, [name, bit] in the order of their bits, and the ones the kernel's dispatcher looks at
    'emu.cause_bits': ('runtime/MyEmulator', 'src/constants.rs', lambda text: [[n, int(b)] for n, b in re.findall(r'^pub const IRQ_CAUSE_(\w+): u32 = 1 << (\d+);', text, re.M)] or None),
    'kernel.irq_handled': ('system/MyKernel', 'src/kernel/irq_dispatch.unsafe.mln', lambda text: list(dict.fromkeys(re.findall(r'cause & \(?IRQ_CAUSE_(\w+)', text))) or None),
    # the network: the MyNet card's registers [name, offset from IO_BASE], commands [name, number] and receive FIFO;
    # the kernel driver's ring; the OS stack's address, limits and timers; the two machines make run-net starts
    # [name, MAC, port taken, port sent to]
    'emu.net_regs': ('runtime/MyEmulator', 'src/constants.rs', lambda text: [[n, int(o, 16)] for n, o in re.findall(r'^pub const NET_(\w+)_ADDR: u32 = IO_BASE \+ (0x[0-9A-Fa-f]+);', text, re.M)] or None),
    'emu.net_cmds': ('runtime/MyEmulator', 'src/constants.rs', lambda text: [[n, int(v)] for n, v in re.findall(r'^pub const NET_CMD_(\w+): u32 = (\d+);', text, re.M)] or None),
    'emu.net_fifo': ('runtime/MyEmulator', 'src/constants.rs', value(r'NET_RX_FIFO_DEPTH: usize = (\d+)')),
    'kernel.net_slots': ('system/MyKernel', 'src/io/net.unsafe.mln', value(r'^const i32 SLOTS = (\d+);')),
    'kernel.net_max_frame': ('system/MyKernel', 'src/io/net.unsafe.mln', value(r'^export const i32 MAX_FRAME = (\d+);')),
    'net.subnet': ('system/MyOS', 'src/net/net.unsafe.mln', lambda text: (lambda m: [int(m.group(i)) for i in (1, 2, 3)] if m else None)(re.search(r'ipv4\.address\((\d+), (\d+), (\d+), host\)', text))),
    'net.prefix': ('system/MyOS', 'src/net/net.unsafe.mln', value(r'^const i32 PREFIX_LENGTH = (\d+);')),
    'net.frames_per_pass': ('system/MyOS', 'src/net/net.unsafe.mln', value(r'^const i32 FRAMES_PER_PASS = (\d+);')),
    'net.arp_retry': ('system/MyOS', 'src/net/net.unsafe.mln', value(r'^const i32 ARP_RETRY_TICKS = (\d+);')),
    'net.arp_tries': ('system/MyOS', 'src/net/net.unsafe.mln', value(r'^const i32 ARP_TRIES = (\d+);')),
    'net.ping_timeout': ('system/MyOS', 'src/net/net.unsafe.mln', value(r'^const i32 PING_TIMEOUT_TICKS = (\d+);')),
    'net.pings': ('system/MyOS', 'src/net/net.unsafe.mln', value(r'^Ping g_pings\[(\d+)\];')),
    'net.ports': ('system/MyOS', 'src/net/net.unsafe.mln', value(r'^UdpPort g_ports\[(\d+)\];')),
    'net.queue_depth': ('system/MyOS', 'src/net/net.unsafe.mln', value(r'^const i32 QUEUE_DEPTH = (\d+);')),
    'net.arp_entries': ('system/MyOS', 'src/net/arp.mln', value(r'ArpEntry entries\[(\d+)\];')),
    'net.pair': ('', 'qa/runners/run_net_pair.py', lambda text: [[n, mac, int(p), int(q)] for n, mac, p, q in re.findall(r'\("(\w)", "([0-9a-fA-F:]+)", (\d+), (\d+)\)', text)] or None),
}


def facts(repos):
    """FACTS as the pinned commits have them, and how many test files there are."""
    out = {}
    pins = {p: sha for p, sha, _u in repos}
    for name, (repo, rel, read) in FACTS.items():
        try:
            text = git(ROOT / repo if repo else ROOT, 'show', f'{pins[repo]}:{rel}')
        except (subprocess.CalledProcessError, KeyError):
            text = None
        got = read(text) if text else None
        if got is None:
            print(f'  fact {name}: not found in {repo or "MyComputer"}/{rel}; the picture leaves it out', file=sys.stderr)
        else:
            out[name] = got
    # which system calls the kernel's gate answers
    try:
        gate = git(ROOT / 'system/MyKernel', 'show', f"{pins['system/MyKernel']}:src/kernel/syscall.unsafe.mln")
        out['syscall.handled'] = [n for n in out.get('syscall.names', []) if f'Syscall::{n}' in gate]
    except (subprocess.CalledProcessError, KeyError):
        print('  fact syscall.handled: the kernel gate could not be read', file=sys.stderr)
    # the records each contract sends by OS_CALL, [record, service], by the contract's path under contracts/
    calls = {}
    for line in git(ROOT, 'ls-tree', '-rz', '--name-only', pins[''], 'contracts').split('\0'):
        if line.endswith('.contract.mln'):
            found = re.findall(r'^export impl OsCall for (\w+) = OsService::(\w+);', git(ROOT, 'show', f"{pins['']}:{line}"), re.M)
            if found:
                calls[line[len('contracts/'):]] = [list(x) for x in found]
    out['contracts.oscalls'] = calls
    tests = []
    for path, sha, _u in repos:
        for line in git(ROOT / path if path else ROOT, 'ls-tree', '-rz', '--name-only', sha).split('\0'):
            if line.endswith('.test.mln'):
                tests.append(f'{path}/{line}' if path else line)
    out['test.files'] = len(tests)
    out['test.names'] = sorted(tests)
    # the services the films' run had: the router's board in the 受付 film is of that run, not of today's code
    films = HERE / 'data' / 'films.json'
    said = (json.loads(films.read_text(encoding='utf-8')).get('sources') or {}).get('MyComputer', '') if films.is_file() else ''
    try:
        got = mln_enum('OsService')(git(ROOT, 'show', f"{str(said).replace('+dirty', '')}:contracts/myos/services.contract.mln")) if said else None
    except subprocess.CalledProcessError:
        got = None
    if got is None:
        print(f'  fact films.os_services: no services contract at the films\' commit {said or "?"}; the film reads today\'s', file=sys.stderr)
    else:
        out['films.os_services'] = got
    return out


# The hand-drawn pages, and where in the map each explains something.
PAGES = [
    ('page/learn-interrupts', 'learn-interrupts.html', ['system/MyKernel/src/kernel/scheduler.unsafe.mln', 'system/MyKernel/src/kernel/irq_dispatch.unsafe.mln',
                                                       'system/MyKernel/src/kernel/thread.unsafe.mln', 'system/MyKernel/src/arch']),
    ('page/learn-overview', 'learn-overview.html', ['.']),
    ('page/learn-cpu', 'learn-cpu.html', ['runtime/MyEmulator/src/machine/cpu_exec.rs', 'runtime/MyEmulator/src/machine/run_loop.rs',
                                         'runtime/MyEmulator/src/instruction.rs']),
    ('page/learn-boot', 'learn-boot.html', ['system/MyFirmware', 'system/MyOS/src/boot', 'system/MyKernel/src/kernel/loader.unsafe.mln']),
    ('page/learn-memory', 'learn-memory.html', ['system/MyKernel/src/mm', 'runtime/MyEmulator/src/machine/mmu.rs']),
    ('page/learn-syscalls', 'learn-syscalls.html', ['system/MyKernel/src/kernel/syscall.unsafe.mln', 'system/MyKernel/src/kernel/user_access.unsafe.mln',
                                                   'contracts/myos/syscall.contract.mln']),
    ('page/learn-requests', 'learn-requests.html', ['system/MyOS/src/ipc', 'system/MyKernel/src/kernel/ipc.unsafe.mln',
                                                   'system/MyAppFramework/src/runtime']),
    ('page/learn-screen', 'learn-screen.html', ['system/MyOS/src/ui/dom/dom_render.mln', 'system/MyOS/src/ui/graphics.unsafe.mln',
                                               'runtime/MyEmulator/src/machine/dma2d.rs']),
    ('page/learn-files', 'learn-files.html', ['system/MyOS/src/fs', 'runtime/MyEmulator/src/machine/ssd.rs', 'tools/mkfs.py']),
    ('page/learn-compiler', 'learn-compiler.html', ['toolchain/MyLangCompiler', 'toolchain/MyAssembler/src/codeGen.c']),
    ('page/learn-build', 'learn-build.html', ['toolchain/MyAssembler', 'toolchain/MyLinker', 'tools/mkfs.py',
                                             'system/MyKernel/src/kernel/loader.unsafe.mln']),
    ('page/learn-network', 'learn-network.html', ['system/MyOS/src/net', 'system/MyKernel/src/io/net.unsafe.mln',
                                                 'runtime/MyEmulator/src/machine/net.rs', 'toolchain/MyStdLib/hosted/net.unsafe.mln']),
    ('page/compiler', 'compiler.html', ['toolchain/MyLangCompiler', 'toolchain/MyAssembler']),
    ('page/boot', 'boot.html', ['system/MyFirmware', 'system/MyOS/src/boot']),
    ('page/kernel', 'kernel.html', ['system/MyKernel', 'system/MyOS']),
    ('page/memory', 'memory.html', ['system/MyKernel/src/mm']),
    ('page/cpu-time', 'cpu-time.html', ['system/MyKernel/src/kernel/scheduler.unsafe.mln', 'system/MyOS/src/proc/stats.unsafe.mln']),
    ('page/disk', 'disk.html', ['system/MyOS/src/fs', 'tools/mkfs.py']),
    ('page/screen', 'screen.html', ['system/MyOS/src/ui/dom']),
    ('page/paint', 'paint.html', ['system/MyOS/src/ui/dom/dom_render.mln', 'system/MyOS/src/ui/compositor.unsafe.mln']),
    ('page/glyphs', 'glyphs.html', ['system/MyOS/src/ui/graphics.unsafe.mln', 'system/MyOS/src/ui/font_sans.mln']),
]
# Pages outside the set, by their address.
ELSEWHERE = [
    ('回路の図', 'https://artifacts.keyhole.work/a/gn07d3cztncc22a3', '機械の図と、cpu.v を Verilator で動かした記録',
     ['hardware/verilator']),
]
FILMS = {'ui': '../film/ui.html', 'key': '../film/key.html', 'cpu': '../film/cpu.html'}

SKIP_DIRS = {'tests', 'test', 'docs', 'doc', 'examples', 'example', 'lab', 'bench', 'benches', 'fixtures',
             'node_modules', 'vendor', 'third_party', '.github', 'qa', 'build', 'issues', 'obj_dir', '__pycache__',
             'testdata', 'golden', 'samples'}
TEST_FILE = re.compile(r'(\.test\.mln$|^test_.*\.py$|_test\.py$|_tests?\.rs$|^tests?\.rs$|Test\.java$|\.spec\.[jt]s$|\.test\.[jt]s$)')
CODE = set(KIND) | {'.sh'}
KEEP = ('qa/runners/',)   # what make build and make run use, inside the folder of tests


def git(repo, *args, data=None, text=True):
    return subprocess.run(['git', '-C', str(repo), *args], check=True, capture_output=True, input=data, text=text).stdout


def github(url):
    m = re.search(r'github\.com[:/]([^/]+)/([^/.]+?)(?:\.git)?$', url.strip())
    return f'https://github.com/{m.group(1)}/{m.group(2)}' if m else None


def repositories():
    """(path in the root, commit, url) for the root at HEAD and each submodule at the commit HEAD pins."""
    head = git(ROOT, 'rev-parse', 'HEAD').strip()
    out = [('', head, github(git(ROOT, 'remote', 'get-url', 'origin')))]
    for line in git(ROOT, 'ls-tree', '-r', head).splitlines():
        meta, path = line.split('\t', 1)
        _mode, kind, sha = meta.split()
        if kind != 'commit':
            continue
        repo = ROOT / path
        if not (repo / '.git').exists():
            sys.exit(f'{path}: no checkout here, so the map would leave it out (git submodule update --init {path})')
        if subprocess.run(['git', '-C', str(repo), 'cat-file', '-e', f'{sha}^{{commit}}'], capture_output=True).returncode:
            sys.exit(f'{path}: {sha[:7]}, which the root pins, is not in its checkout (git -C {path} fetch)')
        try:
            url = github(git(repo, 'remote', 'get-url', 'origin'))
        except subprocess.CalledProcessError:
            url = None
        out.append((path, sha, url))
    return out


def wanted(rel):
    parts = PurePosixPath(rel).parts
    if any(p in SKIP_DIRS for p in parts[:-1]) and not rel.startswith(KEEP):
        return False
    name = parts[-1]
    if TEST_FILE.search(name):
        return False
    suffix = PurePosixPath(name).suffix
    return suffix in CODE or name == 'Makefile'


def read_files(repos):
    """Every code file: (repo index, path in the repo, path in the root, text)."""
    files = []
    for ri, (path, sha, _url) in enumerate(repos):
        repo = ROOT / path if path else ROOT
        blobs = []
        for line in git(repo, 'ls-tree', '-rz', sha).split('\0'):
            if not line:
                continue
            meta, rel = line.split('\t', 1)
            _mode, kind, blob = meta.split()
            if kind == 'blob' and wanted(rel):
                blobs.append((blob, rel))
        if not blobs:
            continue
        raw = subprocess.run(['git', '-C', str(repo), 'cat-file', '--batch'], check=True, capture_output=True,
                             input=''.join(f'{b}\n' for b, _ in blobs).encode()).stdout
        at = 0
        for blob, rel in blobs:
            end = raw.index(b'\n', at)
            size = int(raw[at:end].split()[2])
            body = raw[end + 1:end + 1 + size]
            at = end + 1 + size + 1
            if b'\0' in body[:4096]:
                continue
            files.append({'repo': ri, 'rel': rel, 'path': f'{path}/{rel}' if path else rel,
                          'text': body.decode('utf-8', errors='replace')})
    return files


# ---- the tree ----

def node(name, kind, **kw):
    n = {'n': name, 'k': kind, 'c': [], 'v': [0, 0, 0], 'parent': None}
    n.update(kw)
    return n


def add(parent, child):
    child['parent'] = parent
    child['i'] = len(parent['c'])
    parent['c'].append(child)
    return child


def part_of(path):
    best, plen = None, -1
    for p in PARTS:
        for prefix, label in p[5]:
            if (path == prefix or path.startswith(prefix + '/')) and len(prefix) > plen:
                best, plen = (p, prefix, label), len(prefix)
    return best


def merge_data(named):
    """Runs of three or more pieces of data, or of declarations, with nothing else named between them become one."""
    out, run = [], []

    def flush():
        if len(run) >= 3:
            first, last = run[0], run[-1]
            out.append([f'{first[0]} ほか {len(run) - 1}', run[0][1], first[2], last[2] + last[3] - first[2],
                        [[x[0], x[2]] for x in run]])
        else:
            out.extend(run)
        run.clear()

    for p in named:
        if p[1] in ('data', 'decl') and run and run[-1][1] == p[1]:
            run.append(p)
        elif p[1] in ('data', 'decl'):
            flush()
            run.append(p)
        else:
            flush()
            out.append(p)
    flush()
    return out


def build_tree(files):
    root = node('MyComputer', 'root')
    parts = {}
    for key, name, group, layer, desc, prefixes in PARTS:
        parts[key] = add(root, node(name, 'part', key=key, g=group, l=layer, d=desc))
    by_path, unplaced = {}, []
    for f in files:
        found = part_of(f['path'])
        if not found:
            unplaced.append(f['path'])
            continue
        (key, _name, _g, _l, _d, prefixes), prefix, label = found
        at = parts[key]
        if len(prefixes) > 1:
            sub = next((c for c in at['c'] if c['k'] == 'dir' and c.get('base') == prefix), None)
            at = sub or add(at, node(label, 'dir', base=prefix))
        rel = f['path'][len(prefix) + 1:] if f['path'] != prefix else PurePosixPath(prefix).name
        segs = list(PurePosixPath(rel).parts)
        if len(segs) > 1 and segs[0] == 'src':
            segs = segs[1:]
        for s in segs[:-1]:
            nxt = next((c for c in at['c'] if c['k'] == 'dir' and c['n'] == s), None)
            at = nxt or add(at, node(s, 'dir'))
        named, rest, total = pieces_of(PurePosixPath(f['path']).suffix if PurePosixPath(f['path']).suffix else '', f['text'])
        fn = add(at, node(segs[-1], 'file', f=[f['repo'], f['rel']], rest=rest, path=f['path']))
        fn['v'][0] = total
        for p in merge_data(named):
            piece = add(fn, node(p[0], p[1], at=p[2]))
            piece['v'][0] = p[3]
            if len(p) > 4:
                piece['m'] = p[4]
            del piece['c']
        by_path[f['path']] = fn
    return root, by_path, unplaced


def collapse(n):
    """A folder that holds only one folder takes its name along: a/b."""
    if 'c' not in n:
        return
    for c in n['c']:
        collapse(c)
    if n['k'] == 'dir':
        while len(n['c']) == 1 and n['c'][0]['k'] == 'dir':
            only = n['c'][0]
            n['n'] = f"{n['n']}/{only['n']}"
            n['c'] = only['c']
            for i, c in enumerate(n['c']):
                c['parent'], c['i'] = n, i
    if n['k'] == 'part' and len(n['c']) == 1 and n['c'][0]['k'] == 'dir':
        only = n['c'][0]
        n['c'] = only['c']
        for i, c in enumerate(n['c']):
            c['parent'], c['i'] = n, i


# ---- imports ----

ALIASES = {}
for line in subprocess.run(['git', '-C', str(ROOT), 'show', 'HEAD:mylang.toml'], capture_output=True, text=True).stdout.splitlines():
    m = re.match(r'\s*"(@\w+)"\s*=\s*"([^"]+)"', line)
    if m:
        ALIASES[m.group(1)] = m.group(2).rstrip('/')
MLN_VARIANTS = ('', '.unsafe', '.model', '.contract', '.dom')


def norm(p):
    out = []
    for s in PurePosixPath(p).parts:
        if s == '..':
            if out:
                out.pop()
        elif s != '.':
            out.append(s)
    return '/'.join(out)


def resolve_mln(spec, here, known):
    if spec.startswith('@'):
        alias, _, rest = spec.partition('/')
        if alias not in ALIASES:
            return None
        base = f'{ALIASES[alias]}/{rest}'
    else:
        base = norm(f'{PurePosixPath(here).parent}/{spec}')
    stem = base[:-4] if base.endswith('.mln') else base
    for v in MLN_VARIANTS:
        if f'{stem}{v}.mln' in known:
            return f'{stem}{v}.mln'
    if base.endswith('.masm') and base in known:
        return base
    return None


def imports_of(f, known, by_repo_name):
    """The files f imports, as paths in the root, and how many import lines it has that point at nothing here."""
    path, text, suffix = f['path'], f['text'], PurePosixPath(f['path']).suffix
    here = PurePosixPath(path)
    repo_path = path[:-len(f['rel'])].rstrip('/')
    found, lost = [], 0
    if suffix in ('.mln', '.masm'):
        for spec in re.findall(r'^\s*import\b[^";]*?"([^"]+)"', text, re.M | re.S):
            r = resolve_mln(spec, path, known)
            found.append(r) if r else None
            lost += r is None
    elif suffix in ('.c', '.h', '.cpp', '.hpp'):
        for spec in re.findall(r'^\s*#\s*include\s*"([^"]+)"', text, re.M):
            cands = [norm(f'{here.parent}/{spec}')]
            cands += [norm(f'{repo_path}/{d}/{spec}' if repo_path else f'{d}/{spec}') for d in ('', 'inc', 'include', 'src', 'inc/mylang')]
            r = next((c for c in cands if c in known), None)
            if not r:
                same = by_repo_name.get((repo_path, PurePosixPath(spec).name), [])
                r = same[0] if len(same) == 1 else None
            if not r:
                # a header another repository keeps, found through the include path (ObjectFormat.h, say)
                anywhere = [p for (_rp, name), ps in by_repo_name.items() if name == PurePosixPath(spec).name for p in ps if p.endswith(spec)]
                r = anywhere[0] if len(anywhere) == 1 else None
            found.append(r) if r else None
            lost += r is None
    elif suffix == '.rs':
        crate = f'{repo_path}/src' if repo_path else 'src'
        mod_dir = here.parent if here.name in ('mod.rs', 'lib.rs', 'main.rs') else here.parent / here.stem
        for name in re.findall(r'^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*;', text, re.M):
            r = next((c for c in (f'{mod_dir}/{name}.rs', f'{mod_dir}/{name}/mod.rs') if c in known), None)
            found.append(r) if r else None
        for use in re.findall(r'\buse\s+((?:crate|super)(?:::\w+)+)', text):
            segs = use.split('::')
            base = crate if segs[0] == 'crate' else str(here.parent.parent if here.name == 'mod.rs' else here.parent)
            segs = segs[1:]
            r = None
            for k in range(len(segs), 0, -1):
                stem = f"{base}/{'/'.join(segs[:k])}"
                r = next((c for c in (f'{stem}.rs', f'{stem}/mod.rs') if c in known), None)
                if r:
                    break
            if r and r != path:
                found.append(r)
    elif suffix == '.py':
        pkg = here.parent
        pairs = re.findall(r'^\s*from\s+([.\w]+)\s+import\s+([\w, ()]+)', text, re.M)
        pairs += [(c, '') for c in re.findall(r'^\s*import\s+([\w.]+)', text, re.M)]
        for frm, imp in pairs:
            dots = len(frm) - len(frm.lstrip('.'))
            mod = frm.lstrip('.')
            bases = []
            if dots:
                b = pkg
                for _ in range(dots - 1):
                    b = b.parent
                bases.append(str(b))
            else:
                bases += [repo_path or '.', str(pkg)]
            r = None
            for b in bases:
                stem = norm(f"{b}/{mod.replace('.', '/')}") if mod else norm(b)
                names = [x.strip() for x in imp.replace('(', '').replace(')', '').split(',') if x.strip()] if imp else []
                cands = [f'{stem}/{n}.py' for n in names] + [f'{stem}.py', f'{stem}/__init__.py']
                r = next((c for c in cands if c in known), None)
                if r:
                    break
            if r and r != path:
                found.append(r)
    elif suffix in ('.js', '.mjs', '.ts'):
        for spec in re.findall(r'''(?:from\s*|require\(\s*|import\s*\(?\s*)['"](\.[^'"]+)['"]''', text):
            base = norm(f'{here.parent}/{spec}')
            r = next((c for c in (base, base + '.js', base + '.mjs', base + '.ts', base + '/index.js') if c in known), None)
            found.append(r) if r else None
            lost += r is None
    elif suffix == '.java':
        for spec in re.findall(r'^\s*import\s+(?:static\s+)?([\w.]+)\s*;', text, re.M):
            tail = spec.replace('.', '/') + '.java'
            same = [p for p in by_repo_name.get((repo_path, tail.rsplit('/', 1)[-1]), []) if p.endswith(tail)]
            if same:
                found.append(same[0])
    return [x for x in found if x and x != path], lost


# ---- calls inside a file ----

def same_file_calls(fn):
    """[caller index, callee index] for each function in the file that names another one followed by (."""
    lines = fn['_text'].split('\n')
    names = defaultdict(list)
    for p in fn['c']:
        if p['k'] == 'fn':
            names[p['n'].rsplit('.', 1)[-1]].append(p['i'])
    out = defaultdict(int)
    for p in fn['c']:
        if p['k'] != 'fn':
            continue
        body = '\n'.join(lines[p['at'] - 1:p['at'] - 1 + p['v'][0]])
        body = body.split('{', 1)[1] if '{' in body else ''   # from the body's first brace, so its own name is left out
        body = re.sub(r'//[^\n]*|/\*.*?\*/|"(?:\\.|[^"\\])*"|#[^\n]*', ' ', body, flags=re.S)
        for word in re.findall(r'(?<![\w.])([A-Za-z_]\w*)\s*\(', body):
            for j in names.get(word, []):
                if j != p['i']:
                    out[(p['i'], j)] += 1
    return sorted((i, j, w) for (i, j), w in out.items())


# ---- edges: each pair goes to the deepest box that holds both ends ----

def lineage(n):
    out = []
    while n is not None:
        out.append(n)
        n = n['parent']
    return out[::-1]


def place_edge(a, b, key, *weights):
    if a is b:
        return
    pa, pb = lineage(a), lineage(b)
    k = 0
    while k < min(len(pa), len(pb)) and pa[k] is pb[k]:
        k += 1
    if k == 0 or k >= len(pa) or k >= len(pb):
        return  # one holds the other
    holder, x, y = pa[k - 1], pa[k], pb[k]
    edges = holder.setdefault(key, {})
    cur = edges.setdefault((x['i'], y['i']), [0] * len(weights))
    for i, w in enumerate(weights):
        cur[i] += w


# ---- the recordings ----

def find_piece(fnode, name):
    """The piece of file fnode that a recording's name means: ns.fn, Type.method or a bare name."""
    if fnode is None:
        return None
    tail = name.rsplit('.', 1)[-1]
    best = None
    for p in fnode['c']:
        if p['n'] == name:
            return p
        if p['k'] == 'fn' and (p['n'] == tail or p['n'].endswith('.' + tail)) and best is None:
            best = p
        if p.get('m') and any(m[0] == tail for m in p['m']) and best is None:
            best = p
        if p['k'] in ('data', 'type') and p['n'] == tail and best is None:
            best = p
    if best is None and '.' in name:
        flat = name.replace('.', '_')   # blob.live_row is written blob_live_row
        best = next((p for p in fnode['c'] if p['k'] == 'fn' and p['n'] == flat), None)
    if best is None and '.' in name:
        # a method the compiler made for a type or a model's entity: the type's own piece
        head = name.split('.')[0]
        best = next((p for p in fnode['c'] if p['k'] == 'type' and p['n'] == head), None)
    return best


def main():
    repos = repositories()
    files = read_files(repos)
    known = {f['path'] for f in files}
    by_repo_name = defaultdict(list)
    for f in files:
        repo_path = f['path'][:-len(f['rel'])].rstrip('/')
        by_repo_name[(repo_path, PurePosixPath(f['rel']).name)].append(f['path'])
    root, by_path, unplaced = build_tree(files)
    collapse(root)
    text_of = {f['path']: f['text'] for f in files}
    for p, fn in by_path.items():
        fn['_text'] = text_of[p]

    # namespaces and type names, for the recordings' names
    ns_files, type_files, stem_files = defaultdict(list), defaultdict(list), defaultdict(list)
    for p, fn in by_path.items():
        m = re.search(r'^\s*namespace\s+(\w+)\s*;', fn['_text'], re.M)
        if m:
            ns_files[m.group(1)].append(fn)
        stem = re.sub(r'(\.(unsafe|model|contract|dom))?\.mln$', '', PurePosixPath(p).name)
        if p.endswith('.mln') and (not m or m.group(1) != stem):
            stem_files[stem].append(fn)
        for c in fn['c']:
            if c['k'] == 'type':
                type_files[c['n']].append(fn)

    # imports between files, and who uses each file
    lost_imports = defaultdict(int)
    users = defaultdict(set)
    for f in files:
        targets, lost = imports_of(f, known, by_repo_name)
        lost_imports[f['path'].split('/')[0] if '/' in f['path'] else '.'] += lost
        a = by_path.get(f['path'])
        for t in targets:
            b = by_path.get(t)
            if a is not None and b is not None:
                place_edge(a, b, 'e', 1)
                users[t].add(f['path'])
    part_key = lambda n: lineage(n)[1].get('key')
    for t, who in users.items():
        fn = by_path[t]
        fn['u'] = len(who)
        by_part = defaultdict(int)
        for w in who:
            by_part[part_key(by_path[w])] += 1
        fn['ub'] = dict(sorted(by_part.items()))

    # calls inside each file
    for fn in by_path.values():
        for i, j, w in same_file_calls(fn):
            place_edge(fn['c'][i], fn['c'][j], 'e', w)

    # one way to find the code a recording's name means, for the bytes and the instructions alike
    cache = {}
    named = defaultdict(list)     # a piece's own name, such as Editor.retitle, across all files
    owners_of = defaultdict(set)  # the files with pieces Type.something, by Type
    for f2 in by_path.values():
        for c in f2['c']:
            named[c['n']].append(c)
            if '.' in c['n']:
                owners_of[c['n'].split('.')[0]].add(f2['path'])

    def piece_for(name):
        if name in cache:
            return cache[name]
        generic = re.match(r'__mlg_s_\d+_([A-Za-z]\w*?)_(?:[a-z]\d+_?)*.*?__(\w+)$', name)
        if generic:   # a generic made for one type, Text<48>.append: the generic's own method
            cache[name] = piece_for(f'{generic.group(1)}.{generic.group(2)}')
            return cache[name]
        found = None
        head, _, tail = name.partition('.')
        if len(named.get(name, [])) == 1:
            cache[name] = found = named[name][0]
            return found
        if tail:
            for f2 in ns_files.get(head, []) + type_files.get(head, []):
                found = find_piece(f2, name if f2 in type_files.get(head, []) else tail)
                if found:
                    break
        if found is None:
            found = next((p for f2 in by_path.values() if f2['path'].endswith('.masm') and f2['path'].startswith(IMAGE_SOURCES)
                          for p in f2['c'] if p['n'] == name), None)
        if found is None and head.endswith('_Iter'):
            # a model relation's iterator, node_children_Iter: the relation Node … as children
            want = head[:-5]
            found = next((p for f2 in by_path.values() if f2['path'].endswith('.model.mln') for p in f2['c']
                          if p['k'] == 'data' and '.' in p['n'] and
                          f"{p['n'].split('.')[0].lower()}_{p['n'].split('.')[1]}" == want), None)
        if found is None and tail:
            owners = ns_files.get(head, []) or stem_files.get(head, []) or type_files.get(head, []) or \
                [by_path[p2] for p2 in owners_of.get(head, ())]
            if len(owners) == 1:
                found = owners[0]   # code the compiler made from that file (a model's accessors, a view's update)
        cache[name] = found
        return found

    # bytes in kernel_linked.mbin
    image = json.loads(IMAGE.read_text(encoding='utf-8'))
    b_total = b_lost = 0
    b_missing = defaultdict(int)
    for entry in image['files']:
        fnode = by_path.get(entry['path'])
        if fnode is None and entry['path'] == '(アセンブリ)':
            fnode = None
        for name, size in entry['functions']:
            b_total += size
            target = find_piece(fnode, name) if fnode else None
            if target is None and fnode is None:
                # assembly: the label is in a .masm file that goes into kernel_linked.mbin (not the firmware's)
                target = next((p for f2 in by_path.values() if f2['path'].endswith('.masm') and f2['path'].startswith(IMAGE_SOURCES)
                               for p in f2['c'] if p['n'] == name), None)
            if target is None:
                target = piece_for(name) if name.startswith('__mlg_') or '.' in name else None   # a generic's copy, ns.fn
                if target is not None and target['k'] == 'file' and fnode is not None and target is not fnode:
                    target = None
            if target is None and fnode is not None:
                fnode['_extra_b'] = fnode.get('_extra_b', 0) + size
                continue
            if target['k'] == 'file':
                target['_extra_b'] = target.get('_extra_b', 0) + size
                continue
            if target is None:
                b_lost += size
                b_missing[entry['path']] += size
                continue
            target['v'][1] += size
    for name, module, layer, size in image['pieces']:
        b_total += size
        owners = ns_files.get(module, []) or stem_files.get(module, [])
        target = None
        for f2 in owners:
            target = find_piece(f2, name)
            if target:
                break
        if target is None and len(owners) == 1:
            owners[0]['_extra_b'] = owners[0].get('_extra_b', 0) + size
            continue
        if target is None:
            b_lost += size
            b_missing[f'{module}.{name}'] += size
            continue
        target['v'][1] += size

    # instructions while one key was typed
    calls = json.loads(CALLS.read_text(encoding='utf-8'))
    i_total, i_lost, i_folded = calls['tree']['v'], 0, 0
    i_missing = defaultdict(int)

    def walk(n, caller):
        nonlocal i_lost, i_folded
        if n.get('rest'):
            i_folded += n.get('s', 0)   # the recording folded calls too small to name into 「ほか」
            return
        here = piece_for(n['n'])
        if here is not None and here['k'] == 'file':
            here['_extra_i'] = here.get('_extra_i', 0) + n.get('s', 0)
        elif here is not None:
            here['v'][2] += n.get('s', 0)
        if here is not None:
            if caller is not None and caller is not here:
                place_edge(caller, here, 'r', n.get('v', 0), n.get('k') or 1)
        else:
            i_lost += n.get('s', 0)
            if n.get('s', 0):
                i_missing[n['n']] += n.get('s', 0)
        across = n['n'].startswith('⏎')   # an interrupt or a system call: what runs under it was not called by the code above
        for c in n.get('c', []):
            walk(c, None if across else here if here is not None else caller)

    for c in calls['tree']['c']:
        walk(c, None)

    # the map's nodes and flows
    from myatlas.check import load
    from myatlas.project import Project, Report
    rep = Report()
    _index, _layers, anodes, flows, papers = load(Project(ROOT), rep)
    atlas, flow_list = {}, []
    for f in list(flows) + list(papers.values()):
        ids = {b.get('node') for b in f.get('boxes', [])} | {s.get('ref') for s in f.get('steps', [])}
        ids.discard(None)
        film = FILMS.get(f['id'])
        box_node = {b['id']: b.get('node') for b in f.get('boxes', []) if b.get('id')}
        steps = [[box_node.get(s.get('from')), box_node.get(s.get('to')), s.get('verb') or s.get('kind') or '']
                 for s in f.get('steps', [])]
        flow_list.append({'id': f['id'], 'tab': f.get('tab'), 'title': f.get('title') or f.get('tab'), 'film': film,
                          'paper': f['id'] in papers, 'nodes': sorted(ids), 'steps': steps})
    a_placed = 0
    for nid, an in anodes.items():
        code = an.get('code')
        atlas[nid] = [an.get('title', ''), an.get('layer', ''), an.get('kind', ''), re.sub(r'\[\[([^\]]+)\]\]', r'\1', an.get('text', '') or '')[:240]]
        if not code:
            continue
        fnode = by_path.get(code[0])
        if fnode is None:
            continue
        target = find_piece(fnode, code[1]) if len(code) > 1 and code[1] else None
        (target or fnode).setdefault('a', []).append(nid)
        a_placed += 1

    # pages
    pages = []
    titles = {}
    for folder in sorted((HERE.parent).iterdir()):
        if (folder / 'page.html').is_file():
            m = re.search(r'<title>(.*?)</title>', (folder / 'page.html').read_text(encoding='utf-8'), re.S)
            d = re.search(r'<meta\s+name="description"\s+content="([^"]*)"', (folder / 'page.html').read_text(encoding='utf-8'))
            titles[f'page/{folder.name}'] = (m.group(1).strip() if m else folder.name, d.group(1) if d else '')
    for key, href, paths in PAGES:
        if key not in titles:
            print(f'  page {key} is not here, left out', file=sys.stderr)
            continue
        pages.append({'key': key, 'title': titles[key][0], 'desc': titles[key][1], 'href': href})
        for p in paths:
            # '.' is MyComputer as a whole: the map's first place
            target = root if p == '.' else (by_path.get(p) or next((n for n in all_nodes(root) if n.get('base') == p), None)
                                           or part_at(root, p) or dir_node(root, p))
            if target is None:
                print(f'  page {key}: {p} is not in the map', file=sys.stderr)
                continue
            target.setdefault('p', []).append(len(pages) - 1)
    for title, href, desc, paths in ELSEWHERE:
        pages.append({'key': None, 'title': title, 'desc': desc, 'href': href})
        for p in paths:
            target = dir_node(root, p)
            if target is not None:
                target.setdefault('p', []).append(len(pages) - 1)

    # sums
    def total(n):
        if 'c' not in n:
            return n['v']
        if n['k'] == 'file':
            n['v'][1] = sum(c['v'][1] for c in n['c']) + n.pop('_extra_b', 0)
            n['v'][2] = sum(c['v'][2] for c in n['c']) + n.pop('_extra_i', 0)
            return n['v']
        n['v'] = [0, 0, 0]
        for c in n['c']:
            v = total(c)
            for k in range(3):
                n['v'][k] += v[k]
        return n['v']
    total(root)

    data = {
        'title': '全体の地図',
        'date': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
        'sources': {(p or 'MyComputer'): sha[:7] for p, sha, _u in repos},
        'repos': [{'path': p, 'sha': sha, 'url': u} for p, sha, u in repos],
        'measures': {
            'bytes': {'title': f"{image.get('image', 'kernel_linked.mbin')} の中身", 'sources': dict(image.get('sources') or {}),
                      'text': image.get('text'), 'data': image.get('data'),
                      'total': b_total, 'lost': b_lost, 'stale': stale_of(image.get('sources'), repos),
                      'missing': sorted(([k, v] for k, v in b_missing.items()), key=lambda x: -x[1])[:8]},
            'instr': {'title': calls.get('title', ''), 'date': calls.get('date'), 'sources': dict(calls.get('sources') or {}), 'truncated': bool(calls.get('truncated')),
                      'total': i_total, 'lost': i_lost, 'folded': i_folded, 'stale': stale_of(calls.get('sources'), repos),
                      'missing': sorted(([k, v] for k, v in i_missing.items()), key=lambda x: -x[1])[:8]},
        },
        'flows': flow_list,
        'atlas': atlas,
        'pages': pages,
        'threads': [[t['n'], t['v']] for t in calls['tree'].get('c', [])],
        'facts': facts(repos),
        'desktop': desktop(),
        'extras': extras(),
        'kernel_symbols': kernel_symbols(repos),
        'kernel_symbols_of': None,
        'tree': export(root),
    }
    # the run the symbols are of: the films' (only their film prints them)
    films = HERE / 'data' / 'films.json'
    if data['kernel_symbols'] and films.is_file():
        data['kernel_symbols_of'] = json.loads(films.read_text(encoding='utf-8')).get('sources')
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

    count = defaultdict(int)
    for n in all_nodes(root):
        count[n['k']] += 1
    print(f'wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB): ' + ', '.join(f'{v} {k}' for k, v in sorted(count.items())))
    print(f'  lines {root["v"][0]:,}; bytes {root["v"][1]:,} of {b_total:,} (lost {b_lost:,}); instructions {root["v"][2]:,} of {i_total:,} (folded {i_folded:,}, lost {i_lost:,})')
    for key in ('bytes', 'instr'):
        for repo, said, now, unsure in data['measures'][key]['stale']:
            print(f'  {key} recorded from {repo} {said}{" with changes not committed" if unsure else ""}, the code is at {now}: record again (make atlas-pages)')
    print(f'  map nodes placed {a_placed} of {sum(1 for n in anodes.values() if n.get("code"))}; imports pointing at nothing here: {dict(lost_imports)}')
    if unplaced:
        print(f'  files in no part: {unplaced[:12]}{" …" if len(unplaced) > 12 else ""}')
    for k, v in sorted(b_missing.items(), key=lambda x: -x[1])[:6]:
        print(f'  bytes without code: {k} {v}')
    for k, v in sorted(i_missing.items(), key=lambda x: -x[1])[:6]:
        print(f'  instructions without code: {k} {v}')


def desktop():
    """The screen page's picture of the desktop (copied beside this page's data as desktop.png) and its windows,
    in the picture's pixels: [name, title, x, y, w, h]."""
    pic, dom = HERE.parent / 'screen' / 'data' / 'screen.png', HERE.parent / 'screen' / 'data' / 'dom.json'
    if not (pic.is_file() and dom.is_file()):
        return None
    (HERE / 'data' / 'desktop.png').write_bytes(pic.read_bytes())
    d = json.loads(dom.read_text(encoding='utf-8'))
    k = d.get('scale') or 1
    wins = [[n['name'], n.get('text', ''), *(round(n['bounds'][x] / k) for x in ('x', 'y', 'width', 'height'))]
            for n in d['nodes'] if n.get('role') == 'window' and n.get('visible')]
    return {'title': d.get('title'), 'sources': d.get('sources'), 'windows': wins}


def extras():
    """What the other hand-drawn pages recorded, cut down to what the pictures here draw: the screen page's DOM,
    the boot page's lanes, the disk page's entries, a few of the glyph page's real glyphs, the CPU-time page's
    counts, and the compiler page's real compile of count.mln's main, line by line."""
    import base64
    here, out = HERE.parent, {}
    def load(name):
        f = here / name
        return json.loads(f.read_text(encoding='utf-8')) if f.is_file() else None
    dom = load('screen/data/dom.json')
    if dom:
        k = dom.get('scale') or 1
        out['dom'] = {'title': dom['title'], 'nodes': [[n['id'], n['role'], n['name'], n['parent'], *(round(n['bounds'][x] / k) for x in ('x', 'y', 'width', 'height'))] for n in dom['nodes']]}
    boot = load('boot/data/boot.json')
    if boot:
        out['boot'] = {'end': boot['end'], 'lanes': [[l['key'], l['name'], l['layer'], l['total'], l['runs'][0][0] if l['runs'] else None] for l in boot['lanes']],
                       # the firmware's calls, in the order they ran: [function, first instruction, last, depth]
                       'fw': [[boot['fns'][c[1]][0], c[2], c[3], c[4]] for c in boot['calls'] if c[0] == 'firmware']}
    disk = load('disk/data/disk.json')
    if disk:
        out['disk'] = {'entries': [[e['path'], bool(e.get('dir')), e['first'], e['size'], e.get('chain') or []] for e in disk['entries']],
                       'kernel': {x: disk['kernel'][x] for x in ('block', 'blocks', 'max_blocks', 'bytes')},
                       'image': {x: disk['image'][x] for x in ('bytes', 'host_bytes')},
                       'geometry': {x: disk['geometry'][x] for x in ('BLOCK_SIZE', 'BLOCK_COUNT', 'SB_BLOCK', 'ENTRY_BLOCK', 'BITMAP_BLOCK', 'DATA_START', 'MAX_FILES')},
                       'used': disk['bitmap']['count']}
    cpu = load('cpu-time/data/trace.json')
    if cpu:
        out['cpu'] = {'counts': cpu['counts'], 'lanes': [[l['key'], l['label'], l['layer']] for l in cpu['lanes']], 'title': cpu['title']}
    if cpu:
        seg, marks = cpu['seg'], cpu['marks']
        runs = []   # [account, instructions], consecutive segments of one account merged
        for a, i in zip(seg['a'], seg['i']):
            if runs and runs[-1][0] == a:
                runs[-1][1] += i
            else:
                runs.append([a, i])
        at = [0]
        for i in seg['i']:
            at.append(at[-1] + i)
        place = lambda j: at[min(j, len(at) - 1)]
        out['cpu'].update({
            'runs': runs, 'instructions': at[-1], 'steps': cpu['run']['steps'], 'typed': cpu['run']['text'],
            'ticks': [place(j) for j in marks['ticks']], 'switches': [place(j) for j in marks['switches']],
            'requests': [place(j) for j, _what in marks['requests']], 'summary': cpu['shown'].get('summary'),
            'tasks': [{x: row.get(x) for x in ('name', 'pid', 'threads', 'memory', 'state')} for row in cpu['shown'].get('list') or []],
        })
    if cpu:
        # one real timer interrupt that switched threads: the running thread before the tick, the one after the
        # handler, the handler's instructions and clock units, and how long the first had run since its last switch
        seg, marks = cpu['seg'], cpu['marks']
        acc, kind, units, ins = seg['a'], seg['k'], seg['c'], seg['i']
        for j in marks['ticks']:
            x = j
            while x < len(acc) and kind[x] == 1:
                x += 1
            if 0 < j and x < len(acc) and acc[j - 1] not in (0, acc[x]) and acc[x] != 0:
                r = j - 1
                while r > 0 and acc[r - 1] == acc[j - 1] and (r - 1) not in marks['switches']:
                    r -= 1
                out['cpu']['tick_example'] = {
                    'tick': marks['ticks'].index(j) + 1, 'at': sum(ins[:j]), 'from': cpu['lanes'][acc[j - 1]]['key'], 'to': cpu['lanes'][acc[x]]['key'],
                    'handler_instr': sum(ins[j:x]), 'handler_units': sum(units[j:x]), 'ran_instr': sum(ins[r:j]), 'ran_units': sum(units[r:j]),
                }
                break
    font = load('glyphs/data/font.json')
    if font:
        cov = base64.b64decode(font['coverage'])
        face = font['faces'][0]
        chars = {}
        for ch in 'MyComputer x':
            adv, bx, top, w, h, off = face['glyphs'][ord(ch) - font['first']]
            chars[ch] = [adv, bx, top, w, h, base64.b64encode(cov[off:off + w * h]).decode()]
        out['glyphs'] = {'face': face['name'], 'px': face['px'], 'ascent': face['ascent'], 'line_h': face['line_h'], 'chars': chars}
    comp = load('compiler/data/compiler.json')
    if comp:
        lines = []
        table = comp['lineTable']
        for ln in range(comp['range'][0], comp['range'][1] + 1):
            text = comp['lines'][ln - 1]
            toks = [[x['kind'], x['v']] for x in comp['tokens'] if x['line'] == ln]
            spans = [(e['a'], table[i + 1]['a'] if i + 1 < len(table) else comp['end']) for i, e in enumerate(table) if e['line'] == ln]
            words = [i for i, w in enumerate(comp['words']) if any(a <= w['a'] < b for a, b in spans)]
            wset = set(words)
            masm = [m['text'] for m in comp['masm'] if m.get('kind') == 'instr' and wset & set(m.get('words') or [])]
            mine = {tk['i'] for tk in comp['tokens'] if tk['line'] == ln}
            nodes = [n for n in comp['tree'] if mine & set(n.get('own') or [])]
            top = min((n['d'] for n in nodes), default=None)
            tree = [[n['d'] - top, n['text']] for n in nodes][:8] if nodes else []
            ws = [[comp['words'][i]['asm'], [[f['k'], f['hi'], f['lo'], f['v'], f.get('name', '')] for f in comp['words'][i]['fields']], comp['words'][i]['w'], comp['words'][i]['a'], bool(comp['words'][i].get('fixup')), comp['words'][i]['o']] for i in words]
            lines.append({'line': ln, 'text': text, 'tokens': toks, 'tree': tree, 'masm': masm, 'words': ws})
        out['compile'] = {'source': comp['source'], 'function': comp['function'], 'lines': lines, 'title': comp['title'],
                          # where the linked program's pieces landed: the entry stub, main, the library functions it calls, its strings
                          'layout': {'base': comp['base'], 'entry': [len(comp['entry']) * 4, [w['asm'] for w in comp['entry']]], 'main': [comp['start'], comp['end']],
                                     'callees': sorted([[name, c['a'], c['size'], c['file']] for name, c in comp['callees'].items()], key=lambda x: x[1]),
                                     'strings': sorted([[name, s['addr'], s['len'], s['text']] for name, s in comp['strings'].items()], key=lambda x: x[1]),
                                     'exit': comp.get('entryCall')},
                          # a label's address is the first word after it
                          'labels': [[m['text'].rstrip(':'), next((comp['words'][x['words'][0]]['a'] for x in comp['masm'][i + 1:] if x.get('words')), None)]
                                     for i, m in enumerate(comp['masm']) if m.get('kind') == 'label'],
                          'fixups': [[w['a'], w['asm'], w['o'], w['w']] for w in comp['words'] if w.get('fixup')],
                          'isa': {'ops': {int(n): name for n, name in comp['isa']['ops'].items()}, 'regs': comp['isa']['regs']},
                          # one word of each encoding the CPU reads, from the program itself: [asm, fields, word, address]
                          'forms': [next(([w['asm'], [[f['k'], f['hi'], f['lo'], f['v'], f.get('name', '')] for f in w['fields']], w['w'], w['a']]
                                         for w in comp['words'] if [f['k'] for f in w['fields']] == shape), None)
                                    for shape in (['op', 'ra', 'rb', 'pad'], ['op', 'ra', 'imm'], ['op', 'off'])]}
    return out


def kernel_symbols(repos):
    """Where the interrupt path's functions are in the kernel image this checkout last built (build/
    kernel_linked.mbin.map), or nothing when there is no build. Only the kernel's film prints them, about the run
    record_films.py recorded: when that run was of other code than the root pins now, an address from today's build
    is not the one it ran. Then the symbols an earlier record kept for these films are kept (the whole.json here, else
    the one last committed: its kernel_symbols_of says which films, or its pins were the films' code); with none, they
    are left out until the films are recorded again."""
    films = HERE / 'data' / 'films.json'
    if films.is_file():
        sources = json.loads(films.read_text(encoding='utf-8')).get('sources')
        moved = [x for x in stale_of(sources, repos) if not x[3]]
        if moved:
            for where, text in earlier_records():
                try:
                    old = json.loads(text)
                except ValueError:
                    continue
                pins = [(r['path'], r['sha'], r.get('url')) for r in old.get('repos') or []]
                ours = old.get('kernel_symbols_of') == sources or (pins and not [x for x in stale_of(sources, pins) if not x[3]])
                if old.get('kernel_symbols') and ours:
                    print(f'  kernel symbols kept from {where}: read when the code was the films\' code', file=sys.stderr)
                    return old['kernel_symbols']
            print(f"  kernel symbols left out: the films ran {', '.join(f'{r} {a}' for r, a, _b, _u in moved)}; "
                  f"the code is at {', '.join(f'{r} {b}' for r, _a, b, _u in moved)}", file=sys.stderr)
            return None
    f = ROOT / 'build' / 'kernel_linked.mbin.map'
    if not f.is_file():
        return None
    want = {'irq_dispatch_entry', 'irq_dispatch_dispatch', 'irq_trampoline', 'irq_resume', 'scheduler_tick', 'scheduler_reschedule', 'scheduler_find_next_runnable',
            'syscall_dispatch', 'os_call_router_handle', 'request_gateway_request', 'request_gateway_reply', 'request_channel_submit', 'request_channel_serve'}
    out = {}
    for line in f.read_text(encoding='utf-8', errors='replace').splitlines():
        m = re.match(r'(0x[0-9A-Fa-f]+)\s+(\S+)$', line.strip())
        if m and m.group(2) in want:
            out[m.group(2)] = int(m.group(1), 16)
    return out or None


def earlier_records():
    """[where, text] of the whole.json records made before this one: the one here, and the one last committed."""
    if OUT.is_file():
        yield str(OUT.relative_to(ROOT)) if OUT.is_relative_to(ROOT) else str(OUT), OUT.read_text(encoding='utf-8')
    rel = (HERE / 'data' / 'whole.json').relative_to(ROOT).as_posix()
    try:
        yield f'HEAD:{rel}', git(ROOT, 'show', f'HEAD:{rel}')
    except subprocess.CalledProcessError:
        pass


def part_at(root, path):
    """The part whose only path is path."""
    for key, _name, _g, _l, _d, prefixes in PARTS:
        if len(prefixes) == 1 and prefixes[0][0] == path:
            return next((c for c in root['c'] if c.get('key') == key), None)
    return None


# What goes into kernel_linked.mbin and runs while the key is typed: a recording of these at another commit
# may no longer match the code. (The emulator only runs it.)
GUEST = ('system/MyKernel', 'system/MyOS', 'system/MyAppFramework', 'system/MyFirmware', 'toolchain/MyStdLib')


def stale_of(sources, repos):
    """[repository, recorded commit, commit now, unsure] for each part of the guest the recording saw at another
    commit; unsure when the recording was made with changes not committed, so no commit can say what it saw."""
    pins = {p: sha for p, sha, _u in repos}
    out = []
    for repo, said in (sources or {}).items():
        dirty = str(said).endswith('+dirty')
        said = str(said).replace('+dirty', '')
        if repo == 'MyComputer':
            # of the root, only contracts/ goes into the image
            try:
                same = git(ROOT, 'rev-parse', f'{said}:contracts').strip() == git(ROOT, 'rev-parse', f"{pins['']}:contracts").strip()
            except subprocess.CalledProcessError:
                same = False
            if not same:
                out.append(['contracts', said, pins[''][:7], False])
            elif dirty:
                out.append(['contracts', said, pins[''][:7], True])
        elif repo in GUEST and repo in pins:
            if not pins[repo].startswith(said):
                out.append([repo, said, pins[repo][:7], False])
            elif dirty:
                out.append([repo, said, pins[repo][:7], True])
    return out


def all_nodes(n):
    yield n
    for c in n.get('c', []):
        yield from all_nodes(c)


def dir_node(root, path):
    """The deepest box that holds exactly the files under path."""
    files = [n for n in all_nodes(root) if n['k'] == 'file' and (n['path'] == path or n['path'].startswith(path + '/'))]
    if not files:
        return None
    if len(files) == 1 and files[0]['path'] == path:
        return files[0]
    common = lineage(files[0])
    for f in files[1:]:
        lf = lineage(f)
        k = 0
        while k < min(len(common), len(lf)) and common[k] is lf[k]:
            k += 1
        common = common[:k]
    box = common[-1]
    # a box that also holds other files is too wide; then the page goes on each of the files' own boxes
    held = [n for n in all_nodes(box) if n['k'] == 'file']
    return box if len(held) == len(files) else (files[0] if len(files) == 1 else box)


PIECE = {'fn': 'f', 'decl': 'p', 'type': 't', 'data': 'd'}


def export(n):
    """The node as the page reads it; a piece with nothing more to say is [name, kind, line, lines, bytes, instructions]."""
    if n['k'] in PIECE and not any(n.get(k) for k in ('a', 'p', 'm', 'e', 'r')):
        row = [n['n'], PIECE[n['k']], n['at'], *n['v']]
        while row[-1] == 0 and len(row) > 4:
            row.pop()
        return row
    out = {'n': n['n'], 'k': n['k'], 'v': n['v']}
    for k in ('g', 'l', 'd', 'key', 'f', 'at', 'm', 'a', 'p', 'rest', 'u', 'ub'):
        if n.get(k) not in (None, [], ''):
            out[k] = n[k]
    for key in ('e', 'r'):
        if n.get(key):
            out[key] = [[i, j, *w] for (i, j), w in sorted(n[key].items())]
    if 'c' in n:
        out['c'] = [export(c) for c in n['c']]
    return out


if __name__ == '__main__':
    main()
