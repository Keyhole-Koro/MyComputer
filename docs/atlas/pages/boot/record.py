"""Records the boot of the built system for the page beside this file: from the first instruction the CPU runs
after reset to the desktop with the Editor and the Terminal ready.

data/boot.json: the trace of one boot, with every instruction counted from reset. The emulator is started under
`--control-stdio` with the profiler on, and the trace starts before the guest has run a single instruction
(session.hello does not run it), so the firmware is in it. It holds:
- lanes: which thread was on the CPU, as runs of instructions. The firmware and the kernel's boot are the same
  flow until scheduler.init hands it to task 0, which goes on as the compositor.
- calls: the watched functions below (the firmware's steps, kernel_init's steps, the loader, the UI server's
  requests and paints, the apps' start, view and open) as spans, nested per lane.
- swaps: each frame the system presented, with the screen as it showed it in data/frame-NN.png (halved to the
  UI's own pixels), and whether every pixel was as the frame before; frame-00.png is the screen at reset, and
  reset_colour its colour when it is one colour.
- serial: the lines the firmware and the kernel wrote to the serial port, each at the instruction that wrote it.
- marks: the milestones the page names, and counts (UI requests, interrupts).
- page_tables: how many entries the kernel's identity page tables got, from the profile (myemu --profile): the
  times the line of mmu.map_identity_tables that steps to the next entry ran.
The trace ends at the first frame after the desktop is ready: both windows are on the desktop, both apps wait for
their next event, the Terminal's shell waits for a line, and the UI server painted after its last request.

The guest runs only while a control request is served: the waits here are `screen.next_frame`, which runs it to
its next frame. The disk image is copied sparsely, so the run does not change the build's.
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
from myprofiler import pictures, session, trace  # noqa: E402
from mydomtester import MyOS, MyOSError  # noqa: E402

TIMER_INTERVAL_US = 1000
MAX_FRAMES = 200          # next_frame calls before giving up
DEADLINE_S = 600

# The functions to log, by program and by the name the source gives them.
WATCH = {
    'kernel': [
        # the firmware (system/MyFirmware), linked into the same program as the kernel
        'main_fw_main', 'load_block', 'print_str', 'jump_to_kernel',
        # system/MyOS/src/boot/main.unsafe.mln and what it calls
        'kernel_main', 'kernel_init', 'kernel_boot_banner', 'kernel_arch_init', 'heap.init',
        'enable_kernel_paging', 'mmu.create_page_directory', 'mmu.setup_identity_kernel_mapping',
        'mmu.build_identity_tables', 'mmu.enable_paging',
        'desktop.init', 'graphics.init', 'dom.init', 'dom.create_node', 'desktop.create_taskbar', 'fs.init', 'console.init',
        'app.install', 'app.install_app', 'request_channel.init', 'os_call_router.init', 'dom_automation.dump',
        'compositor.paint_first_frame', 'dom_render.render_all', 'graphics.present',
        'scheduler.init', 'irq.set_handler', 'irq.enable', 'heap.enable_locking', 'scheduler.spawn_kernel_thread',
        'app.launch_named', 'console.spawn_file', 'loader.spawn_from_buffer',
        # the UI server, on task 0
        'compositor.run', 'compositor.present_frame', 'dom_render.render_scene', 'ui_protocol.handle',
        'app.window_ready',
        # the other kernel threads, named by what they call first
        'shell.read_char', 'automation_transport.has_request',
        # every character on the serial port
        'serial.putc',
    ],
    'editor': ['Editor.start', 'Editor.view', 'runtime.show_main', 'Editor.open', 'app_transport.request',
               'app_transport.idle'],
    'terminal': ['Terminal.start', 'Terminal.view', 'runtime.show_main', 'Terminal.open', 'app_transport.request',
                 'app_transport.idle'],
    'sh': ['app.main', 'ulib.print', 'ulib.read_line', 'sys_read'],
}
NOT_CALLS = {'serial.putc'}   # kept as the serial track, not as spans
KERNEL_THREADS = {'shell.read_char': 'shell', 'automation_transport.has_request': 'automation'}


def layer_of(path):
    """The map's layer a source file belongs to (docs/atlas): app, lib, os, kernel, or other (the firmware)."""
    if not path:
        return 'other'
    if path.startswith('system/MyOS/src/apps/'):
        return 'app'
    if path.startswith(('system/MyAppFramework/', 'toolchain/MyStdLib/')):
        return 'lib'
    if path.startswith('system/MyOS/'):
        return 'os'
    if path.startswith('system/MyKernel/'):
        return 'kernel'
    return 'other'



def halve(picture):
    """The picture at half its size, each pixel the mean of four: the UI draws at twice its own pixels."""
    w = picture.width // 2
    rows = []
    mean = lambda p, q, r, s: (p + q + r + s + 2) >> 2  # noqa: E731
    for y in range(0, picture.height - 1, 2):
        a, b = picture.rows[y], picture.rows[y + 1]
        row = bytearray(w * 3)
        for c in range(3):
            row[c::3] = bytes(map(mean, a[c::6], a[c + 3::6], b[c::6], b[c + 3::6]))
        rows.append(bytes(row))
    return pictures.Picture(w, len(rows), rows)


class Boot:
    """The trace as it grows, with each event's function named, and whether the desktop is ready."""

    def __init__(self, os, programs):
        self.os = os
        self.programs = programs
        self.spaces: dict[int, str] = {}
        self.events: list[dict] = []
        self.next = 0
        self.watched = {(program, name) for program, names in WATCH.items() for name in names}

    def read(self):
        result = self.os._request('trace.read', {'since': self.next}, timeout=120)
        for space in result['spaces']:
            if space['space'] not in self.spaces:
                self.spaces[space['space']] = trace.identify(space, self.programs)
        for e in result['events']:
            self.events.append(self.named(e))
        self.next = result['next']
        return result['events']

    def named(self, e):
        e = dict(e)
        e['program'] = 'kernel' if e['space'] == 0 else self.spaces.get(e['space'], '')
        if e['kind'] in ('enter', 'exit'):
            program = self.programs.get(e['program'])
            f = program.function_at(e['pc']) if program else None
            e['fn'] = f.name if f and (e['program'], f.name) in self.watched else None
        return e

    def ready(self):
        """The retired count of the frame that showed the desktop ready, or None."""
        ev = self.events
        seen = lambda prog, name, kind='enter': [i for i, e in enumerate(ev) if e.get('fn') == name and e['program'] == prog and e['kind'] == kind]  # noqa: E731
        windows = seen('kernel', 'app.window_ready', 'exit')
        if len(windows) < 2:
            return None
        for app in ('editor', 'terminal'):
            shown = seen(app, 'runtime.show_main', 'exit')
            if not shown or not [i for i in seen(app, 'app_transport.idle') if i > shown[0]]:
                return None
        if not seen('sh', 'sys_read'):
            return None
        handled = seen('kernel', 'ui_protocol.handle', 'exit')
        last = max([windows[-1], *(handled[-1:])])
        swaps = [e for e in ev[last + 1:] if e['kind'] == 'swap']
        return swaps[0]['retired'] if swaps else None


def record(args, run: Path):
    programs = trace.load_programs(run)
    trace.thread_variable(run)
    watch = []
    for program, names in WATCH.items():
        for name in names:
            pc = programs[program].find(name).pc
            # a user program's address is the same in every process: its events are told apart by their space
            watch.append({'pc': pc, 'space': 0} if program == 'kernel' else pc)
    flags = [*session.emulator_arguments(run, run / 'profile.json'), '--timer-interval', str(TIMER_INTERVAL_US)]
    command = [str(args.myemu), '-i', str(run / 'firmware_linked.mbin'), '--control-stdio', '--disk', str(run / 'disk.img'), *flags]
    # MyOS.launch would send os.ready, which runs the guest to the desktop before a trace could start.
    process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1)
    os = MyOS(process)
    frames = []      # (retired of the swap, path of the halved picture, whether the screen is the same as before)
    seen = [None]

    def keep(path):
        """The screen now, halved, at `path`; and whether every pixel is what the last picture showed."""
        os._request('screen.screenshot', {'path': str(run / 'screen.png')})
        screen = pictures.read(run / 'screen.png')
        digest = hashlib.sha256(b''.join(screen.rows)).hexdigest()
        same, seen[0] = digest == seen[0], digest
        pictures.write(halve(screen), path)
        if not seen[1:]:
            # the screen at reset: whether it is one colour, and which
            first = screen.rows[0][:3]
            seen.append(first.hex() if all(row == first * screen.width for row in screen.rows) else None)
        return same
    started = time.monotonic()
    try:
        hello = os._request('session.hello', {}, timeout=15)
        if hello.get('protocol') != 2:
            raise SystemExit(f'unsupported automation protocol: {hello!r}')
        frames.append((0, run / 'frame-00.png', keep(run / 'frame-00.png')))
        begun = os._request('trace.start', {'watch': watch, 'interrupts': True, 'limit': 1_000_000})
        boot = Boot(os, programs)
        end = None
        for _ in range(MAX_FRAMES):
            os._request('screen.next_frame', {}, timeout=60)
            new = boot.read()
            swaps = [e for e in new if e['kind'] == 'swap']
            if swaps:
                # the guest stops within a run budget after the swap, before another pass can present
                path = run / f'frame-{len(frames):02d}.png'
                frames.append((swaps[-1]['retired'], path, keep(path)))
                if len(swaps) > 1:
                    print(f'warning: {len(swaps)} frames in one step; kept the last', file=sys.stderr)
            end = boot.ready()
            if end is not None or time.monotonic() - started > DEADLINE_S:
                break
        if end is None:
            raise SystemExit('the desktop never became ready')
        os._request('trace.stop', {})
        written = os._request('trace.write', {'path': str(run / 'raw.json')}, timeout=300)
        # the instructions counted at each address since reset, for what one page-table entry took
        os._request('profile.write', {'path': str(run / 'profile-end.json')}, timeout=120)
        snapshot = os._request('dom.snapshot', {})
    finally:
        os.close()
        os._stderr_thread.join(timeout=5)
    print(f'{written["events"]} events, desktop ready at {end:,} instructions, {len(frames)} pictures, '
          f'{time.monotonic() - started:.0f} s')
    raw = json.loads((run / 'raw.json').read_text(encoding='utf-8'))
    log = ''.join(os._log)
    return raw, boot, end, frames, snapshot, log, begun, seen[1]


def page_table_entries(run, programs, profile):
    """How many entries mmu.map_identity_tables wrote into the kernel's page tables: the times the line of its
    inner loop that steps `entry` to the next page ran, by the profile's count at that line's first address. (The
    line that writes the entry, `mem.write_word(...)`, has no row of its own in the line table: mlc gives a
    statement that calls through a namespace no `.loc`, so its code counts in the line before.) Only the first
    page directory builds these tables (mmu.setup_identity_kernel_mapping), so every count there is the boot's."""
    kernel = programs['kernel']
    f = kernel.find('mmu.map_identity_tables')
    end = kernel.starts[kernel.starts.index(f.pc) + 1]
    files, first = {}, {}
    for line in (run / 'kernel_linked.mbin.lines').read_text(encoding='utf-8').splitlines():
        kind, _, rest = line.partition(' ')
        if kind == 'file':
            index, _, path = rest.partition(' ')
            files[index] = path
        elif kind == 'line':
            address, index, number, _ = rest.split(' ')
            pc = int(address, 16)
            if f.pc <= pc < end:
                first.setdefault((files[index], int(number)), pc)
    hits = {h['pc']: h['hits'] for h in profile['pc_hits'] if h['space'] == 0}
    for (path, number), pc in sorted(first.items(), key=lambda item: item[1]):
        text = Path(path).read_text(encoding='utf-8').splitlines()[number - 1].strip()
        if text.replace(' ', '').startswith('entry=entry+'):
            return {'entries': hits.get(pc, 0), 'function': 'mmu.map_identity_tables', 'file': trace.relative(path),
                    'line': number, 'source': text}
    return None


def build_document(raw, boot, end, frames, snapshot, log, programs, reset_colour):
    events = [boot.named(e) for e in raw['events']]
    events = [e for e in events if e['retired'] <= end]
    kernel = programs['kernel']
    first = {}      # function name -> first thread it ran on, for naming kernel threads
    for e in events:
        if e['kind'] == 'enter' and e.get('fn'):
            first.setdefault(e['fn'], e['thread'])

    # ---- lanes: which flow each instruction belongs to ----
    kernel_entry = next(e['retired'] for e in events if e.get('fn') == 'kernel_main' and e['kind'] == 'enter')
    users = {}
    for e in events:
        if e['program'] not in ('kernel', '') and e['thread'] >= 0:
            users.setdefault(e['thread'], e['program'])
    named = {first[f]: n for f, n in KERNEL_THREADS.items() if f in first}

    def lane_of(thread, at):
        if thread == -2:
            return 'firmware' if at < kernel_entry else 'boot'
        if thread == 0:
            return 'boot'
        if thread == -1:
            return 'idle'
        if thread in users:
            return users[thread]
        return named.get(thread, f'thread {thread}')

    runs: dict[str, list] = {}
    thread, last = raw['stacks'][0]['thread'] if raw['stacks'] else -2, 0
    cuts = sorted([e['retired'] for e in events if e['kind'] == 'switch'] + [kernel_entry, end])
    switches = {e['retired']: e['thread'] for e in events if e['kind'] == 'switch'}
    for at in cuts:
        if at > last:
            lane = lane_of(thread, last)
            r = runs.setdefault(lane, [])
            if r and r[-1][1] == last:
                r[-1][1] = at
            else:
                r.append([last, at])
            last = at
        if at in switches:
            thread = switches[at]

    # ---- calls as spans, nested per lane ----
    fns: list = []
    index: dict = {}

    def fn_index(program, name):
        key = (program, name)
        if key not in index:
            f = programs[program].find(name)
            index[key] = len(fns)
            fns.append([name, program, f.file, layer_of(f.file)])
        return index[key]

    stacks: dict[str, list] = {}
    calls = []
    handed = False
    for e in events:
        lane = lane_of(e['thread'], e['retired'])
        if e['kind'] == 'switch' and e['thread'] == 0 and not handed:
            # scheduler.init gives the boot flow to task 0 on a stack of its own: what it was in ends there
            handed = True
            stack = stacks.setdefault('boot', [])
            while stack and stack[-1][1] != 'kernel_init':
                call = stack.pop()
                calls.append([call[0], call[2], call[3], e['retired'], len(stack)])
        if e['kind'] not in ('enter', 'exit') or not e.get('fn') or e['fn'] in NOT_CALLS:
            continue
        if e['fn'] == 'kernel_main' and e['kind'] == 'enter':
            # the firmware jumped here: its calls never return
            stack = stacks.setdefault('firmware', [])
            while stack:
                call = stack.pop()
                calls.append([call[0], call[2], call[3], e['retired'], len(stack)])
        stack = stacks.setdefault(lane, [])
        if e['kind'] == 'enter':
            stack.append([lane, e['fn'], fn_index(e['program'], e['fn']), e['retired']])
        else:
            names = [c[1] for c in stack]
            if e['fn'] in names:
                while stack:
                    call = stack.pop()
                    calls.append([call[0], call[2], call[3], e['retired'], len(stack)])
                    if call[1] == e['fn']:
                        break
    for lane, stack in stacks.items():
        while stack:
            call = stack.pop()
            calls.append([call[0], call[2], call[3], end, len(stack), 1])   # still running at the end
    calls.sort(key=lambda c: (c[2], c[4]))

    # ---- the serial port: the firmware's lines by print_str, the kernel's characters by serial.putc ----
    text = log[log.find('firmware:'):] if 'firmware:' in log else ''
    fw_calls = [e for e in events if e.get('fn') == 'print_str' and e['kind'] == 'enter']
    putcs = [e for e in events if e.get('fn') == 'serial.putc' and e['kind'] == 'enter']
    serial, ok = [], True
    lines = text.split('\n')
    at = 0
    for e in fw_calls:
        if at >= len(lines):
            ok = False
            break
        serial.append({'at': e['retired'], 'lane': lane_of(e['thread'], e['retired']), 'text': lines[at]})
        at += 1
    rest = '\n'.join(lines[at:])
    if len(rest) < len(putcs):
        ok = False
    line, line_at, line_lane = '', None, None
    for ch, e in zip(rest, putcs):
        lane = lane_of(e['thread'], e['retired'])
        if line_at is not None and lane != line_lane and line:
            # another thread took the port in the middle of a line (the shell's prompt has no newline)
            serial.append({'at': line_at, 'lane': line_lane, 'text': line})
            line, line_at = '', None
        if line_at is None:
            line_at, line_lane = e['retired'], lane
        if ch == '\n':
            serial.append({'at': line_at, 'lane': line_lane, 'text': line})
            line, line_at = '', None
        else:
            line += ch
    if line_at is not None:
        serial.append({'at': line_at, 'lane': line_lane, 'text': line})

    # ---- milestones ----
    def find(name, kind='enter', program='kernel', nth=0, after=0):
        hits = [e['retired'] for e in events if e.get('fn') == name and e['kind'] == kind and e['program'] == program and e['retired'] >= after]
        return hits[nth] if len(hits) > nth else None

    def runs_from(lane):
        return runs[lane][0][0] if runs.get(lane) else None

    launches = [e['retired'] for e in events if e.get('fn') == 'app.launch_named' and e['kind'] in ('enter', 'exit')]
    windows = [e for e in events if e.get('fn') == 'app.window_ready' and e['kind'] == 'exit']
    # which app each window was: the app whose show_main was open when window_ready ran
    window_of = {}
    for w in windows:
        best = None
        for app in ('editor', 'terminal'):
            shown = find('runtime.show_main', 'enter', app)
            if shown is not None and shown <= w['retired'] and (best is None or shown > best[1]):
                best = (app, shown)
        if best:
            window_of[best[0]] = w['retired']
    swaps = [e['retired'] for e in events if e['kind'] == 'swap']
    marks = {
        'reset': 0,
        'firmware': find('main_fw_main'),
        'jump': find('jump_to_kernel'),
        'kernel': kernel_entry,
        'paging': find('enable_kernel_paging'),
        'identity': find('mmu.setup_identity_kernel_mapping'),
        'identity_end': find('mmu.setup_identity_kernel_mapping', 'exit'),
        'paging_end': find('enable_kernel_paging', 'exit'),
        'desktop': find('desktop.init'),
        'install': find('app.install'),
        'install_end': find('app.install', 'exit'),
        'first_paint': find('compositor.paint_first_frame'),
        'first_swap': swaps[0] if swaps else None,
        'scheduler': find('scheduler.init'),
        'irq_on': find('irq.enable', 'exit'),
        'launch_editor': launches[0] if launches else None,
        'editor_loaded': launches[1] if len(launches) > 1 else None,
        'launch_terminal': launches[2] if len(launches) > 2 else None,
        'terminal_loaded': launches[3] if len(launches) > 3 else None,
        'editor_runs': runs_from('editor'),
        'terminal_runs': runs_from('terminal'),
        'compositor': find('compositor.run'),
        'terminal_window': window_of.get('terminal'),
        'sh_runs': runs_from('sh'),
        'sh_waits': find('sys_read', 'enter', 'sh'),
        'editor_window': window_of.get('editor'),
        'editor_idle': find('app_transport.idle', 'enter', 'editor', after=find('runtime.show_main', 'exit', 'editor') or 0),
        'terminal_idle': find('app_transport.idle', 'enter', 'terminal', after=find('runtime.show_main', 'exit', 'terminal') or 0),
        'ready': end,
    }
    causes = {}
    for e in events:
        if e['kind'] == 'irq':
            for c in trace.cause_names(e['cause']):
                causes[c] = causes.get(c, 0) + 1
    count = lambda name, program='kernel': sum(1 for e in events if e.get('fn') == name and e['kind'] == 'enter' and e['program'] == program)  # noqa: E731
    counts = {
        'blocks': count('load_block'),
        'apps_installed': count('app.install_app'),
        'ui_requests': count('ui_protocol.handle'),
        'requests': {app: count('app_transport.request', app) for app in ('editor', 'terminal')},
        'paints': count('compositor.present_frame'),
        'interrupts': causes,
        'serial_chars': len(putcs),
    }
    windows_now = [n['name'] or n['text'] for n in snapshot['nodes'] if n['role'] == 'window']
    lane_names = {'firmware': 'ファームウェア', 'boot': '起動の流れ → コンポジタ', 'shell': 'シリアルのシェル',
                  'automation': '自動操作の窓口', 'editor': 'Editor', 'terminal': 'Terminal', 'sh': 'sh',
                  'idle': '休み（idle）'}
    lane_layer = {'firmware': 'other', 'boot': 'os', 'shell': 'os', 'automation': 'os', 'editor': 'app',
                  'terminal': 'app', 'sh': 'app', 'idle': 'other'}
    order = ['firmware', 'boot', 'shell', 'automation', 'editor', 'terminal', 'sh', 'idle']
    lanes = [{'key': k, 'name': lane_names.get(k, k), 'layer': lane_layer.get(k, 'other'), 'runs': runs[k],
              'total': sum(b - a for a, b in runs[k])}
             for k in sorted(runs, key=lambda k: order.index(k) if k in order else 99)]
    return {
        'end': end, 'stopped': raw['events'][-1]['retired'] if raw['events'] else end,
        'fns': fns, 'lanes': lanes, 'calls': calls,
        'swaps': [{'at': at, 'frame': path.name, **({'same': True} if same else {})} for at, path, same in frames],
        'reset_colour': reset_colour,
        'serial': serial, 'serial_ok': ok, 'marks': marks, 'counts': counts,
        'ready': {'windows': windows_now, 'starting': snapshot.get('starting')},
        'truncated': raw.get('truncated', False),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--build', type=Path, default=ROOT / 'build')
    parser.add_argument('--myemu', type=Path, default=trace.DEFAULT_MYEMU)
    args = parser.parse_args()
    out = HERE / 'data'
    with tempfile.TemporaryDirectory(prefix='atlas-boot-') as temporary:
        run = trace.copy_build(args.build, Path(temporary))
        programs = trace.load_programs(run)
        try:
            raw, boot, end, frames, snapshot, log, begun, reset_colour = record(args, run)
        except MyOSError as error:
            raise SystemExit(f'the emulator failed: {error}')
        document = build_document(raw, boot, end, frames, snapshot, log, programs, reset_colour)
        profile = json.loads((run / 'profile-end.json').read_text(encoding='utf-8'))
        document['page_tables'] = page_table_entries(run, programs, profile)
        del profile
        build = trace.build_info(run, programs)
        out.mkdir(parents=True, exist_ok=True)
        for old in out.glob('frame-*.png'):
            old.unlink()
        for _, path, _ in frames:
            shutil.copyfile(path, out / path.name)
    date = datetime.datetime.now().astimezone().isoformat(timespec='seconds')
    document = {'title': '電源を入れてからデスクトップまで', 'date': date, 'sources': build['sources'],
                'timer_interval_us': TIMER_INTERVAL_US, 'watching': begun.get('watching'), **document}
    (out / 'boot.json').write_text(json.dumps(document, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'wrote {out / "boot.json"} ({len(document["calls"])} calls, {len(document["serial"])} serial lines, '
          f'{len(frames)} frames, ready at {end:,})')


if __name__ == '__main__':
    main()
