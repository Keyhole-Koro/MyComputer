"""第 12 章の「やってみる」: count を自分でリンクし直し、1 つだけ変えた .mbin を Terminal から起こす。

    python3 docs/atlas/pages/learn-build/try.py                  # the build's own link: count2 runs like count
    python3 docs/atlas/pages/learn-build/try.py --no-header      # linked without --header: no 'MBIN' words
    python3 docs/atlas/pages/learn-build/try.py --base 0x00100000   # linked at the kernel's addresses
    python3 docs/atlas/pages/learn-build/try.py --start-last     # start.mobj linked last: __START__ is past the first page

It compiles and assembles count as qa/runners/build_user_apps.py does (start.masm and count.mln, and what they import),
then runs mllinker itself on those objects with the one change asked for, so the command it prints is the whole
difference. The image goes in /bin/count2 on a disk tools/mkfs.py makes next to it, with the build's kernel and
programs (as qa/runners/run_system.py lays the disk out). Then it boots that disk, types `count2` into the Terminal and
prints what the Terminal and the kernel's log said. Everything it makes is under build/course-sandbox/learn-build/try/;
the build's own files are only read. Needs `make build` first. About 20 seconds.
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
WORK = ROOT / 'build' / 'course-sandbox' / 'learn-build' / 'try'
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
sys.dont_write_bytecode = True
NAME = 'count2'


def objects(work: Path) -> list[Path]:
    """count's objects in the order the build links them, compiled under work/obj."""
    from qa.runners.build_toolchain import Builder, Target
    from qa.runners.build_user_apps import USER_CODE_BASE, USER_DIR
    roots = [USER_DIR / 'lib' / 'start.masm', USER_DIR / 'apps' / 'count.mln']
    with open(work / 'build.log', 'w', encoding='utf-8') as log:
        builder = Builder(work / 'obj', out=log, jobs=2)
        builder.build([Target(roots=roots, out=work / 'count.mbin', base=USER_CODE_BASE, header=True)])
    from qa.runners.build_toolchain import collect_root_sources
    found, _ = collect_root_sources(roots, [], False)
    return builder.link_order(found)


def link(objs: list[Path], args, work: Path) -> Path:
    from qa.runners.build_toolchain import MLLINKER
    if args.start_last:
        objs = [o for o in objs if o.name != 'start.mobj'] + [o for o in objs if o.name == 'start.mobj']
    out = work / f'{NAME}.mbin'
    cmd = [str(MLLINKER), '--base', args.base] + ([] if args.no_header else ['--header']) + [str(out), *map(str, objs)]
    flags = ['--base', args.base] + ([] if args.no_header else ['--header'])
    print('mllinker ' + ' '.join(flags) + f' {out.name} ' + ' '.join(Path(o).name for o in objs))
    run = subprocess.run(cmd, capture_output=True, text=True)
    print(run.stdout.replace(str(ROOT) + '/', ''), end='')
    if run.returncode:
        print(run.stderr, end='')
        raise SystemExit(run.returncode)
    return out


def make_disk(program: Path, work: Path) -> Path:
    from qa.runners.build_user_apps import gui_app_name, gui_app_sources
    build = ROOT / 'build'
    disk = work / 'disk.img'
    cmd = [sys.executable, str(ROOT / 'tools' / 'mkfs.py'), str(disk), '--kernel', str(build / 'kernel_linked.mbin'), '--dir', 'bin', '--dir', 'apps']
    gui = {gui_app_name(p) for p in gui_app_sources()}
    for mbin in sorted((build / 'user').glob('*.mbin')):
        cmd += ['--file', f'{"apps" if mbin.stem in gui else "bin"}/{mbin.stem}={mbin}']
    cmd += ['--file', f'bin/{NAME}={program}']
    subprocess.run(cmd, check=True, capture_output=True, text=True)
    return disk


def boot_and_type(disk: Path) -> tuple[list[str], list[str]]:
    from mydomtester import MyOS, expect
    build = ROOT / 'build'
    with MyOS.launch(build / 'firmware_linked.mbin', disk=disk) as os:
        term = os.get_by_test_id('terminal')
        expect(term).to_be_visible()
        expect(os.get_by_role('window', name='Editor')).to_be_visible()
        os.raise_window('Terminal')
        term.click()
        os._type(NAME)
        before = len(os._log)
        os._press('enter')
        deadline, text = time.monotonic() + 60, ''
        while time.monotonic() < deadline:
            node = term.snapshot()
            text = node.value or node.text
            tail = text[text.rfind(f'$ {NAME}'):]
            if ('[pid' in tail and ']' in tail[tail.find('[pid'):]) or f'{NAME}: ' in tail:
                break
        tail = text[text.rfind(f'$ {NAME}'):]
        lines = [line for line in tail.split('\n') if line.strip()]
        log = [line.rstrip('\n') for line in os._log[before:] if line.startswith(('loader:', 'irq:', 'mmu:'))]
    return lines, log


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--no-header', action='store_true', help='link without --header (no MBIN words)')
    ap.add_argument('--base', default='0x40000000', help='the address the text is linked at (default 0x40000000)')
    ap.add_argument('--start-last', action='store_true', help='link start.mobj last instead of first')
    args = ap.parse_args()
    if WORK.exists():
        shutil.rmtree(WORK)
    WORK.mkdir(parents=True)
    program = link(objects(WORK), args, WORK)
    disk = make_disk(program, WORK)
    try:
        lines, log = boot_and_type(disk)
    finally:
        disk.unlink(missing_ok=True)
    print('Terminal:')
    for line in lines[:14]:
        print(f'  {line}')
    print('kernel log:')
    for line in log or ['(nothing)']:
        print(f'  {line}')


if __name__ == '__main__':
    main()
