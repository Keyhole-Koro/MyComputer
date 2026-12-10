"""第 7 章の「やってみる」: a program of a few lines makes one syscall, with the number and the pointer you choose,
and prints the two registers it came back with: r1, the status, and r2, the value or what went wrong.

    python3 docs/atlas/pages/learn-syscalls/sc.py 10               # OS_CALL LOG with its own LogArgs: Ok
    python3 docs/atlas/pages/learn-syscalls/sc.py 10 0x50000000    # the same, with a pointer to nothing: BadAddress
    python3 docs/atlas/pages/learn-syscalls/sc.py 10 0x00100000    # a pointer into the kernel's code: BadAddress
    python3 docs/atlas/pages/learn-syscalls/sc.py 99               # a number no syscall has: UnknownSyscall

It writes the program (sc.unsafe.mln, and sc.masm, a stub like MyStdLib's os_call with the number you chose) and
builds it with the toolchain as qa/runners/build_user_apps.py builds the console programs, makes a disk image with
it in /bin next to the build's programs (as qa/runners/run_system.py does), boots the system on that disk, types
`sc` into the Terminal, and prints what the Terminal and the kernel's log said. Everything it makes is under
build/course-sandbox/learn-syscalls/sc/; the build's own disk is only read. Needs `make build` first. About 10 seconds.
"""
from __future__ import annotations

import argparse
import os as _os
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
WORK = ROOT / 'build' / 'course-sandbox' / 'learn-syscalls' / 'sc'
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
sys.dont_write_bytecode = True

STUB = '''export sc_call

; SyscallStatus sc_call(i32 a1, i32 a2, i32 *value_out): MyStdLib's os_call with another number
sc_call:
  movi r1, {number}
  syscall
  store r7, r2
  mov pc, lr
'''

SOURCE = '''namespace app;

import ulib from "{ulib}";
import {{ sys_write }} from "{sys}";
import {{ sc_call }} from "sc.masm";
import {{ OsService, LogArgs }} from "@contracts/myos/services.contract.mln";

/** Prints a word as 0x and eight hex digits. */
void print_hex(i32 v) {{
    char out[10];
    out[0] = '0';
    out[1] = 'x';
    i32 i = 0;
    while (i < 8) {{
        i32 d = (v >> (28 - 4 * i)) & 15;
        if (d < 10) {{ out[2 + i] = (char)('0' + d); }} else {{ out[2 + i] = (char)('A' + d - 10); }}
        i++;
    }}
    i32 written = 0;
    sys_write(1, &out[0], 10, &written);
}}

/** Makes syscall {number} once and prints r1 and r2 as it came back. */
export i32 main() {{
    LogArgs args = LogArgs {{ text: "hello from sc", length: 13 }};
    i32 value = 0;
    i32 status = sc_call({a1}, {a2}, &value);
    ulib.print("r1 = ");
    ulib.print_i32(status);
    ulib.print(", r2 = ");
    print_hex(value);
    ulib.println("");
    return status;
}}
'''


def build_program(number: int, address: int | None, work: Path) -> Path:
    from qa.runners.build_toolchain import Builder, Target
    from qa.runners.build_user_apps import USER_CODE_BASE, USER_DIR
    src = work / 'sc.unsafe.mln'
    lib = Path(_os.path.relpath(USER_DIR / 'lib', work))
    if number == 10:   # OS_CALL: r5 is the service, r6 the address of its arguments
        a1, a2 = 'OsService::LOG', f'0x{address:08X}' if address is not None else '(i32)&args'
    else:
        a1, a2 = '0', f'0x{address:08X}' if address is not None else '0'
    src.write_text(SOURCE.format(ulib=lib / 'ulib.mln', sys=lib / 'sys.masm', number=number, a1=a1, a2=a2), encoding='utf-8')
    (work / 'sc.masm').write_text(STUB.format(number=number), encoding='utf-8')
    out = work / 'sc.mbin'
    with open(work / 'build.log', 'w', encoding='utf-8') as f:
        Builder(work / 'obj', out=f).build([Target(roots=[USER_DIR / 'lib' / 'start.masm', src], out=out, base=USER_CODE_BASE, header=True)])
    return out


def make_disk(program: Path, build: Path, work: Path) -> Path:
    from qa.runners.build_user_apps import gui_app_name, gui_app_sources
    disk = work / 'disk.img'
    cmd = [sys.executable, str(ROOT / 'tools' / 'mkfs.py'), str(disk), '--kernel', str(build / 'kernel_linked.mbin'), '--dir', 'bin', '--dir', 'apps']
    gui = {gui_app_name(p) for p in gui_app_sources()}
    for mbin in sorted((build / 'user').glob('*.mbin')):
        cmd += ['--file', f'{"apps" if mbin.stem in gui else "bin"}/{mbin.stem}={mbin}']
    cmd += ['--file', f'bin/sc={program}']
    subprocess.run(cmd, check=True, capture_output=True, text=True)
    return disk


def run(number: int, address: int | None, build: Path = ROOT / 'build', work: Path = WORK) -> dict:
    """Builds sc for this number and address, boots on a disk with it, types `sc` into the Terminal. Returns what
    was seen: the Terminal's lines from the command on, the kernel's lines meanwhile, and the program's source."""
    from mydomtester import MyOS, expect
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    program = build_program(number, address, work)
    disk = make_disk(program, build, work)
    seen = {'number': number, 'address': address, 'source': (work / 'sc.unsafe.mln').read_text(encoding='utf-8'),
            'stub': (work / 'sc.masm').read_text(encoding='utf-8')}
    try:
        with MyOS.launch(build / 'firmware_linked.mbin', disk=disk) as os:
            term = os.get_by_test_id('terminal')
            expect(term).to_be_visible()
            expect(os.get_by_role('window', name='Editor')).to_be_visible()
            os.raise_window('Terminal')
            term.click()
            os._type('sc')
            before = len(os._log)
            os._press('enter')
            deadline = time.monotonic() + 30
            text = ''
            while time.monotonic() < deadline:
                node = term.snapshot()
                text = node.value or node.text
                tail = text[text.rfind('$ sc'):]
                if '[pid' in tail and ']' in tail[tail.find('[pid'):]:
                    break
            time.sleep(0.3)
            tail = text[text.rfind('$ sc'):]
            seen['terminal'] = [line for line in tail.split('\n') if line.strip()][:4]
            seen['kernel'] = [line.rstrip('\n') for line in os._log[before:] if line.startswith(('[pid', 'irq:', 'syscall'))]
    finally:
        disk.unlink(missing_ok=True)
    return seen


def report(seen: dict) -> list[str]:
    """What main prints for a run."""
    what = f'syscall {seen["number"]}' + (f', r6 = 0x{seen["address"]:08X}' if seen['address'] is not None else '')
    return [what, 'Terminal:', *[f'  {line}' for line in seen['terminal']],
            'kernel log:', *[f'  {line}' for line in seen['kernel'] or ['(nothing)']]]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('number', type=lambda s: int(s, 0), help='the syscall number sc puts in r1, e.g. 10 (OS_CALL) or 99')
    ap.add_argument('address', nargs='?', type=lambda s: int(s, 0), help='for 10: the address put in r6 instead of its own LogArgs')
    ap.add_argument('--build', type=Path, default=ROOT / 'build')
    args = ap.parse_args()
    print('\n'.join(report(run(args.number, args.address, args.build))))


if __name__ == '__main__':
    main()
