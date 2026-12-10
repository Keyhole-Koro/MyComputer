"""第 8 章の「やってみる」: a program of a few lines sends the Editor's request itself, with one thing changed, and you
see what the gateway, the server and the Editor's window make of it.

    python3 docs/atlas/pages/learn-requests/ask.py                    # SET_TEXT to the Editor's window 10, from another process
    python3 docs/atlas/pages/learn-requests/ask.py --s0 0x50000000    # the same, with S0 at an address the program does not have

The program (ask.unsafe.mln, written next to what it builds) fills a Request as the SDK's send_text does, sends it
with OS_CALL REQUEST through MyStdLib's myos_service.call, and prints what came back; when the request was queued it
takes the reply as app_transport.request does (REPLY, and WAIT_NOTIFICATION while there is none). It is built with
the toolchain as qa/runners/build_user_apps.py builds the console programs, put in /bin on a copy of the build's disk
(as qa/runners/run_system.py lays the disk out), and started by typing `ask` into the Terminal. Then this prints what
the Terminal showed and the Editor's title, read from the DOM. Everything it makes is under
build/course-sandbox/learn-requests/ask/; the build's own disk is only read. Needs `make build` first. About 10 seconds.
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
WORK = ROOT / 'build' / 'course-sandbox' / 'learn-requests' / 'ask'
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
sys.dont_write_bytecode = True

SOURCE = '''namespace app;

import ulib from "{ulib}";
import myos_service from "@std/platform/myos/service.mln";
import {{ sys_wait_notification }} from "@std/platform/myos/syscall.masm";
import {{ OsService }} from "@contracts/myos/services.contract.mln";
import {{ SyscallFailure }} from "@contracts/myos/syscall.contract.mln";
import {{ Request, RequestDomain, TransportSignal }} from "@contracts/myapp/message.contract.mln";
import {{ UiOp }} from "@contracts/myapp/ui.contract.mln";
import {{ Result }} from "@std/core/result.mln";

/** Prints what one OS_CALL answered: Ok and r2, or the failure's status and r2. */
i32 show(str what, Result<i32, SyscallFailure> answer) {{
    ulib.print(what);
    return case answer of {{
        Ok(value) -> ({{ ulib.print(" Ok "); ulib.print_i32(value); ulib.println(""); value; }});
        Err(failure) -> ({{ ulib.print(" status "); ulib.print_i32((i32)failure.status); ulib.print(" r2 "); ulib.print_i32(failure.payload); ulib.println(""); -1; }});
    }};
}}

/** Sends SET_TEXT to node {node} as the SDK's send_text does, then takes the reply. */
export i32 main() {{
    Request m = Request {{}};
    m.domain = RequestDomain::UI;
    m.op = UiOp::SET_TEXT;
    m.a0 = {node};
    m.s0 = {s0};
    m.s0_len = 5;
    m.s1 = "";
    i32 queued = show("REQUEST", myos_service.call(OsService::REQUEST, (i32)&m));
    if (queued != 1) {{ return 1; }}
    i32 r[2];
    r[0] = -1;
    while (show("REPLY", myos_service.call(OsService::REPLY, (i32)(&r[0]))) == 0) {{
        i32 woke = 0;
        sys_wait_notification(TransportSignal::REPLY, &woke);
    }}
    ulib.print("answer ");
    ulib.print_i32(r[0]);
    ulib.println("");
    return 0;
}}
'''


def build_program(node: int, s0: str, work: Path) -> Path:
    from qa.runners.build_toolchain import Builder, Target
    from qa.runners.build_user_apps import USER_CODE_BASE, USER_DIR
    src = work / 'ask.unsafe.mln'
    ulib = Path('../' * len(work.relative_to(ROOT).parts)) / (USER_DIR / 'lib' / 'ulib.mln').relative_to(ROOT)
    src.write_text(SOURCE.format(node=node, s0=s0, ulib=ulib.as_posix()), encoding='utf-8')
    out = work / 'ask.mbin'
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
    cmd += ['--file', f'bin/ask={program}']
    subprocess.run(cmd, check=True, capture_output=True, text=True)
    return disk


def run(node: int = 10, s0: str = '"hello"', build: Path = ROOT / 'build', work: Path = WORK):
    """Builds ask, boots on a disk with it, types `ask` into the Terminal. Returns the Editor's title before and
    after, and the Terminal's lines from the command on."""
    from mydomtester import MyOS, expect
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    program = build_program(node, s0, work)
    disk = make_disk(program, build, work)
    seen = {'node': node, 's0': s0}
    try:
        with MyOS.launch(build / 'firmware_linked.mbin', disk=disk) as os:
            term = os.get_by_test_id('terminal')
            expect(term).to_be_visible()
            editor = os.get_by_role('window', name='Editor')
            expect(editor).to_be_visible()
            seen['title_before'] = editor.snapshot().text
            os.raise_window('Terminal')
            term.click()
            os._type('ask')
            os._press('enter')
            deadline = time.monotonic() + 30
            text = ''
            while time.monotonic() < deadline:
                node_ = term.snapshot()
                text = node_.value or node_.text
                tail = text[text.rfind('$ ask'):]
                if '[pid' in tail and ']' in tail[tail.find('[pid'):]:
                    break
            tail = text[text.rfind('$ ask'):]
            seen['terminal'] = [line for line in tail.split('\n') if line.strip()][:8]
            seen['title_after'] = editor.snapshot().text
    finally:
        disk.unlink(missing_ok=True)
    return seen


def report(seen):
    """What main prints for a run."""
    return [f'ask sends SET_TEXT to node {seen["node"]} with s0 = {seen["s0"]}', 'Terminal:', *[f'  {line}' for line in seen['terminal']],
            f'Editor\'s title: before "{seen["title_before"]}", after "{seen["title_after"]}"']


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--node', type=int, default=10, help='the node SET_TEXT names (default: 10, the Editor\'s window)')
    ap.add_argument('--s0', type=lambda s: int(s, 0), help='put this address in S0 instead of the program\'s own "hello"')
    ap.add_argument('--build', type=Path, default=ROOT / 'build')
    args = ap.parse_args()
    s0 = f'(char*)0x{args.s0:08X}' if args.s0 is not None else '"hello"'
    print('\n'.join(report(run(args.node, s0, args.build))))


if __name__ == '__main__':
    main()
