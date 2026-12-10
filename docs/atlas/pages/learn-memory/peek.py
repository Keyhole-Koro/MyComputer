"""第 6 章の「やってみる」: a program of two lines reads one word at an address you choose, and you see what the MMU
and the kernel make of it.

    python3 docs/atlas/pages/learn-memory/peek.py 0x40000000     # its own code: it exits with the word it read
    python3 docs/atlas/pages/learn-memory/peek.py 0x50000000     # nothing mapped there: a page fault
    python3 docs/atlas/pages/learn-memory/peek.py 0x00100000     # the kernel's code: a privilege violation
    python3 docs/atlas/pages/learn-memory/peek.py 0x40001000     # its own data: it exits with the word there

It writes the program (peek.unsafe.mln) and builds it with the toolchain as qa/runners/build_user_apps.py builds the
console programs, makes a disk image with it in /bin next to the build's programs (as qa/runners/run_system.py
does), boots the system on that disk, types `peek` into the Terminal, and prints what the Terminal and the
kernel's log said. Everything it makes is under build/course-sandbox/learn-memory/peek/; the build's own disk is
only read. Needs `make build` first. About 10 seconds.
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
WORK = ROOT / 'build' / 'course-sandbox' / 'learn-memory' / 'peek'
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
sys.dont_write_bytecode = True

SOURCE = '''namespace app;

/** Reads the word at {addr} and ends with it as the exit code. */
export i32 main() {{
    i32 *p = (i32 *){addr};
    return *p;
}}
'''


def build_program(addr: int, work: Path) -> Path:
    from qa.runners.build_toolchain import Builder, Target
    from qa.runners.build_user_apps import USER_CODE_BASE, USER_DIR
    src = work / 'peek.unsafe.mln'
    src.write_text(SOURCE.format(addr=f'0x{addr:08X}'), encoding='utf-8')
    out = work / 'peek.mbin'
    log = work / 'build.log'
    with open(log, 'w', encoding='utf-8') as f:
        Builder(work / 'obj', out=f).build([Target(roots=[USER_DIR / 'lib' / 'start.masm', src], out=out, base=USER_CODE_BASE, header=True)])
    return out


def make_disk(program: Path, build: Path, work: Path) -> Path:
    from qa.runners.build_user_apps import gui_app_name, gui_app_sources
    disk = work / 'disk.img'
    cmd = [sys.executable, str(ROOT / 'tools' / 'mkfs.py'), str(disk), '--kernel', str(build / 'kernel_linked.mbin'), '--dir', 'bin', '--dir', 'apps']
    gui = {gui_app_name(p) for p in gui_app_sources()}
    for mbin in sorted((build / 'user').glob('*.mbin')):
        cmd += ['--file', f'{"apps" if mbin.stem in gui else "bin"}/{mbin.stem}={mbin}']
    cmd += ['--file', f'bin/peek={program}']
    subprocess.run(cmd, check=True, capture_output=True, text=True)
    return disk


def run(addr: int, build: Path = ROOT / 'build', work: Path = WORK, trace_flags=None, on_trace=None):
    """Builds peek for addr, boots on a disk with it, types `peek` into the Terminal. Returns what was seen:
    the program's header, the Terminal's lines from the command on, the kernel's lines meanwhile."""
    from mydomtester import MyOS, expect
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    program = build_program(addr, work)
    disk = make_disk(program, build, work)
    seen = {'addr': addr, 'program': program.stat().st_size}
    try:
        with MyOS.launch(build / 'firmware_linked.mbin', disk=disk, extra_args=trace_flags) as os:
            term = os.get_by_test_id('terminal')
            expect(term).to_be_visible()
            expect(os.get_by_role('window', name='Editor')).to_be_visible()
            os.raise_window('Terminal')
            term.click()
            os._type('peek')
            before = len(os._log)
            if on_trace:
                on_trace(os, 'start')
            os._press('enter')
            deadline = time.monotonic() + 30
            text = ''
            while time.monotonic() < deadline:
                node = term.snapshot()
                text = node.value or node.text
                tail = text[text.rfind('$ peek'):]
                if '[pid' in tail and ']' in tail[tail.find('[pid'):]:
                    break
            if on_trace:
                on_trace(os, 'stop')
            tail = text[text.rfind('$ peek'):]
            seen['terminal'] = [l for l in tail.split('\n') if l.strip()][:4]
            seen['kernel'] = [l.rstrip('\n') for l in os._log[before:] if l.startswith('irq:')]
    finally:
        disk.unlink(missing_ok=True)
    return seen


def report(seen):
    """What main prints for a run."""
    return [f'peek reads the word at 0x{seen["addr"]:08X}', 'Terminal:', *[f'  {line}' for line in seen['terminal']],
            'kernel log:', *[f'  {line}' for line in seen['kernel'] or ['(nothing)']]]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('addr', type=lambda s: int(s, 0), help='the address peek reads, e.g. 0x50000000')
    ap.add_argument('--build', type=Path, default=ROOT / 'build')
    args = ap.parse_args()
    print('\n'.join(report(run(args.addr, args.build))))


if __name__ == '__main__':
    main()
