"""Records what the cpu-time page shows: who had the CPU, tick by tick, while the Task Manager took its readings.

The built system runs under `myemu --control-stdio` with the profiler on. The Editor is made narrower so the
Task Manager, opened beside it, is never covered. Then a trace logs every thread switch, interrupt and return,
with the instructions retired so far and the timer's clock at each, and the calls that move the kernel's time
accounts: `scheduler.charge_elapsed` (the time up to the clock is charged), `scheduler.charge_to` (to whom from
now on), `scheduler.charge_wait` and `scheduler.wait_in_wfi` (a kernel thread waits in WFI on idle's account),
`proc_stats.fill` (PROC_STATS is read) and, in the Task Manager, `Tasks.tick` (it takes a reading) and
`runtime.next` (it is done showing it). Meanwhile the machine is left alone, a sentence is typed into the
Editor key by key, it is left alone, the Editor's window is dragged down and back, and it is left alone again.
After each reading, once a frame has shown it, the Task Manager's window is kept as the screen showed it.
Afterwards the DOM gives what the Task Manager showed: its graph's CPU shares, one a reading, and its list at
the last one. A second run, without the profiler, drags the Editor's window while the emulator's timeline
samples how many instructions a second it runs: the speed the profiler takes away.

data/trace.json: the stretch as segments between events, each with the account its time was charged to (as
the kernel charges it: the span from one charge to the next goes to what the time was being charged to at
the second), whether it ran in an interrupt or a system call, and its clock units and instructions; where
the readings, the timer interrupts, the driver's requests and the frames fall among them; what the Task
Manager showed; and the constants that make the clock, read from the sources.
data/reading-<n>.png: the Task Manager's window after the trace's reading n, at the UI's own pixels.

The guest runs only while a control request is served, so the waits are `screen.next_frame`. The trace is
read while it grows (`trace.read`, which does not run the guest) only between steps, and the screen is kept
(`screen.screenshot`, which does not either) while the guest stands still.
"""
from __future__ import annotations

import argparse
import datetime
import importlib.util
import json
import re
import shutil
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
from myprofiler import pictures, session, trace  # noqa: E402
from mydomtester import MyOS, expect  # noqa: E402
from apps_e2e_test import launch_app, wait_text_contains  # noqa: E402

TIMER_INTERVAL_US = 1000
TEXT = 'The quick brown fox jumps over the lazy dog.'
QUIET_READINGS = (3, 2, 2)    # readings left alone before typing, after it, and after the drag
DRAG_STEPS = 40               # pointer moves down, and as many back up
DRAG_STEP = 8                 # screen pixels a move
SPEED_STEPS = 240             # moves of the drag that measures the emulator's speed without the profiler
NARROWER = 480                # screen pixels the Editor is made narrower by
SHOT_HEIGHT = 340             # UI pixels of the Task Manager's window kept: title, CPU, graph and list
KERNEL_WATCH = ('scheduler.charge_elapsed', 'scheduler.charge_to', 'scheduler.charge_wait', 'scheduler.wait_in_wfi',
                'proc_stats.fill')
TASKS_WATCH = ('Tasks.tick', 'runtime.next')


def source_constant(path, pattern):
    """A number a source file defines, so the page states what the code says."""
    found = re.search(pattern, (ROOT / path).read_text(encoding='utf-8'))
    if not found:
        raise SystemExit(f'{path}: no match for {pattern}')
    return int(found.group(1).replace('_', ''))


def constants():
    timer = 'runtime/MyEmulator/src/machine/timer.rs'
    return {
        'floor': source_constant(timer, r'const MIN_INSTRS_PER_TICK: u64 = ([\d_]+);'),
        'units': 1 << source_constant(timer, r'pub const CLOCK_SHIFT: u32 = (\d+);'),
        'interval_us': TIMER_INTERVAL_US,
        'reading_ticks': source_constant('system/MyOS/src/apps/tasks.dom.mln', r'@timer\((\d+)\)'),
        'resync_periods': source_constant(timer, r'> period \* (\d+)'),
    }


class Watcher:
    """Follows the trace as it grows: the Task Manager's readings and the frames after them."""

    def __init__(self, os, programs, tasks_pcs):
        self.os = os
        self.programs = programs
        self.tick, self.next = tasks_pcs
        self.spaces = {}
        self.at = 0
        self.readings = 0      # Tasks.tick returns seen
        self.shown = 0         # readings a frame has shown since
        self.state = None      # None, 'ticked' (Tasks.tick returned), 'sent' (back in runtime.next)

    def read(self):
        result = self.os._request('trace.read', {'since': self.at}, timeout=120)
        for s in result['spaces']:
            if s['space'] not in self.spaces:
                self.spaces[s['space']] = trace.identify(s, self.programs)
        for e in result['events']:
            tasks = e['space'] and self.spaces.get(e['space']) == 'tasks'
            if tasks and e['kind'] == 'exit' and e.get('pc') == self.tick:
                self.readings += 1
                self.state = 'ticked'
            elif tasks and e['kind'] == 'enter' and e.get('pc') == self.next and self.state == 'ticked':
                self.state = 'sent'
            elif e['kind'] == 'swap' and self.state == 'sent':
                self.state = None
                self.shown = self.readings
        self.at = result['next']


def record_run(args, run, programs, shots):
    kernel, tasks = programs['kernel'], programs['tasks']
    watch = [{'pc': kernel.find(name).pc, 'space': 0} for name in KERNEL_WATCH]
    tasks_pcs = [tasks.find(name).pc for name in TASKS_WATCH]
    watch += tasks_pcs   # in every space: the events in other programs are dropped afterwards
    trace.thread_variable(run)
    flags = [*session.emulator_arguments(run, run / 'profile.json'), '--timer-interval', str(TIMER_INTERVAL_US)]
    steps = []
    with MyOS.launch(run / 'firmware_linked.mbin', disk=run / 'disk.img', myemu_path=args.myemu, extra_args=flags) as os:
        expect(os.get_by_role('window', name='Editor')).to_be_visible()
        expect(os.get_by_role('window', name='Terminal')).to_be_visible()
        os.raise_window('Editor')
        # The Editor narrower, by its resize grip, so the Task Manager beside it is never covered.
        box = os.get_by_role('window', name='Editor').snapshot().bounds
        gx, gy = box.x + box.width - 8, box.y + box.height - 8
        os._pointer_sequence([{'type': 'move', 'x': gx, 'y': gy}, {'type': 'down', 'button': 'left'},
                              *({'type': 'move', 'x': gx - NARROWER * k // 8, 'y': gy} for k in range(1, 9)),
                              {'type': 'up', 'button': 'left'}])
        launch_app(os, 'Task Manager')
        expect(os.get_by_role('window', name='Task Manager')).to_be_visible()
        wait_text_contains(os.get_by_test_id('process-list'), '\ntasks\t')
        os.get_by_test_id('editor-text').click()
        snap = os.snapshot()
        editor = trace.node(snap, role='window', name='Editor').bounds
        window = trace.node(snap, role='window', name='Task Manager').bounds
        if editor.x + editor.width > window.x:
            print(f'warning: the Editor ({editor}) still covers the Task Manager ({window})', file=sys.stderr)
        for _ in range(3):
            os._request('screen.next_frame', {}, timeout=60)

        os._request('trace.start', {'watch': watch, 'interrupts': True, 'limit': 4_000_000})
        watcher = Watcher(os, programs, tasks_pcs)
        kept = set()

        def keep_shown():
            """Keeps the Task Manager's window once a frame has shown a reading not kept yet."""
            watcher.read()
            if watcher.shown and watcher.shown not in kept:
                kept.add(watcher.shown)
                path = run / f'shot-{watcher.shown}.png'
                os._request('screen.screenshot', {'path': str(path)})
                shots[watcher.shown] = path

        def quiet(readings):
            target = watcher.readings + readings
            deadline = time.monotonic() + 120
            while (watcher.readings < target or watcher.shown < watcher.readings) and time.monotonic() < deadline:
                os._request('screen.next_frame', {}, timeout=60)
                keep_shown()
            steps.append(['quiet', watcher.readings])

        keep_shown()
        quiet(QUIET_READINGS[0])
        for i, ch in enumerate(TEXT):
            os._request('input.key.type', {'text': ch}, timeout=60)
            if i % 6 == 5:
                keep_shown()
        steps.append(['typed', watcher.readings])
        quiet(QUIET_READINGS[1])
        x, y = editor.x + editor.width // 2, editor.y + 16   # the Editor's title bar
        moves = [{'type': 'move', 'x': x, 'y': y + DRAG_STEP * k} for k in range(1, DRAG_STEPS + 1)]
        moves += [{'type': 'move', 'x': x, 'y': y + DRAG_STEP * k} for k in range(DRAG_STEPS - 1, -1, -1)]
        os._request('input.pointer.sequence', {'events': [{'type': 'move', 'x': x, 'y': y}, {'type': 'down', 'button': 'left'},
                                                          *moves, {'type': 'up', 'button': 'left'}]}, timeout=600)
        keep_shown()
        steps.append(['dragged', watcher.readings])
        quiet(QUIET_READINGS[2])
        os._request('trace.stop', {})
        raw_path = run / 'raw.json'
        written = os._request('trace.write', {'path': str(raw_path)}, timeout=600)
        dom = os._request('dom.snapshot', {})
    print(f'{written["events"]} events{" (cut short)" if written.get("truncated") else ""}, '
          f'{watcher.readings} readings, {len(shots)} kept')
    return raw_path, dom, window, steps, bool(written.get('truncated'))


def speed_run(args, run):
    """How fast the emulator runs the guest without the profiler: the timeline's samples of instructions a
    second while the Editor's window is dragged, which keeps the CPU busy."""
    with MyOS.launch(run / 'firmware_linked.mbin', disk=run / 'disk.img', myemu_path=args.myemu,
                     extra_args=['--timer-interval', str(TIMER_INTERVAL_US)]) as os:
        expect(os.get_by_role('window', name='Editor')).to_be_visible()
        os.raise_window('Editor')
        box = os.get_by_role('window', name='Editor').snapshot().bounds
        x, y = box.x + box.width // 2, box.y + 16
        os._request('timeline.start', {})
        moves = [{'type': 'move', 'x': x, 'y': y + DRAG_STEP * (k if k <= SPEED_STEPS // 2 else SPEED_STEPS - k)}
                 for k in range(1, SPEED_STEPS + 1)]
        os._request('input.pointer.sequence', {'events': [{'type': 'move', 'x': x, 'y': y}, {'type': 'down', 'button': 'left'},
                                                          *moves, {'type': 'up', 'button': 'left'}]}, timeout=600)
        path = run / 'timeline.json'
        os._request('timeline.write', {'path': str(path)}, timeout=120)
    samples = [e['args']['M/s'] for e in json.loads(path.read_text(encoding='utf-8'))['traceEvents']
               if e.get('ph') == 'C' and 'M/s' in e.get('args', {})]
    return sorted(samples, reverse=True)


def kernel_thread_names(raw, kernel):
    """A kernel thread by the outermost `*.run` on its stack when the trace started."""
    names = {}
    for stack in raw['stacks']:
        runs = []
        for frame in stack['frames']:
            if frame['space']:
                continue
            for pc in (frame['return'], frame['pc']):
                f = kernel.function_at(pc) if pc is not None else None
                if f and f.name.endswith('.run'):
                    runs.append(f.name)
        if runs:
            names[stack['thread']] = runs[0]
    return names


KERNEL_THREADS = {'compositor.run': 'コンポジタ', 'automation_ui.run': '自動操作', 'shell.run': 'シリアルのシェル'}


def segments(raw, programs):
    """The trace as segments between events, each charged as the kernel charges it, and its marks."""
    kernel = programs['kernel']
    spaces = {s['space']: trace.identify(s, programs) for s in raw['spaces']}
    pc = {name: kernel.find(name).pc for name in KERNEL_WATCH}
    tick_pc = programs['tasks'].find('Tasks.tick').pc
    events = raw['events']
    stacks = {s['thread']: [f['pc'] for f in s['frames'] if f['space'] == 0] for s in raw['stacks']}

    running = events[0]['thread'] if events else -1
    # What the time is being charged to when the trace starts: a kernel thread waiting in WFI charges idle.
    waiting = running >= 0 and pc['scheduler.wait_in_wfi'] in stacks.get(running, [])
    account = None if running < 0 or waiting else running
    in_kernel = {t: True for t in stacks}   # switched out: each resumes in the scheduler and leaves by iret
    # The thread running when the trace starts is in an interrupt if it next returns from one or is switched out.
    first = next((e['kind'] for e in events if e['kind'] in ('irq', 'iret', 'switch')), 'irq')
    in_kernel[running] = first in ('iret', 'switch')
    # Interrupt frames each thread entered while the trace ran. Only these log their iret ("frames entered
    # under an earlier trace no longer log their exits", profiler.rs), so a thread switched back into a frame it
    # entered before the trace started leaves it without an event: it is taken as out of the kernel at once.
    opened = {}
    in_wait = set()        # threads inside charge_wait: the charge_to there charges idle
    last = raw['started']
    segs = []              # [running, in an interrupt or syscall, clock units, instructions]
    charges = []           # (boundary, account): the time up to the boundary since the last charge is the account's
    marks = {'readings': [], 'read_end': [], 'ticks': [], 'switches': [], 'requests': [], 'swaps': [], 'tick_enter': [],
             'tasks_tick': []}
    counts = {'switch': 0, 'irq': {}}
    users = {}
    for e in events:
        dc, di = e['clock'] - last['clock'], e['retired'] - last['retired']
        if dc or di:
            segs.append([running, 1 if in_kernel.get(running, True) else 0, dc, di])
        last = e
        kind, space, at = e['kind'], e['space'], len(segs)
        if space and e['thread'] >= 0:
            users.setdefault(e['thread'], spaces.get(space, 'user'))
        if kind == 'switch':
            counts['switch'] += 1
            marks['switches'].append(at)
            running = e['thread']
            # It resumes in the scheduler, in the frame it was switched out in, and leaves it by iret.
            in_kernel[running] = opened.get(running, 0) > 0
        elif kind == 'irq':
            opened[e['thread']] = opened.get(e['thread'], 0) + 1
            in_kernel[e['thread']] = True
            for c in trace.cause_names(e['cause']):
                counts['irq'][c] = counts['irq'].get(c, 0) + 1
            if e['cause'] & 1:
                marks['ticks'].append(at)
        elif kind == 'iret':
            opened[e['thread']] = max(0, opened.get(e['thread'], 0) - 1)
            in_kernel[e['thread']] = opened[e['thread']] > 0
        elif kind == 'request':
            marks['requests'].append([at, e['method']])
        elif kind == 'swap':
            marks['swaps'].append(at)
        elif kind in ('enter', 'exit') and space == 0:
            name = next((n for n, p in pc.items() if p == e['pc']), None)
            if kind == 'enter' and name == 'scheduler.charge_elapsed':
                charges.append((at, account))
            elif kind == 'enter' and name == 'scheduler.charge_to':
                account = None if e['thread'] in in_wait or running < 0 else running
            elif name == 'scheduler.charge_wait':
                (in_wait.add if kind == 'enter' else in_wait.discard)(e['thread'])
            elif name == 'proc_stats.fill':
                marks['readings' if kind == 'enter' else 'read_end'].append(at)
        elif kind in ('enter', 'exit') and space and spaces.get(space) == 'tasks' and e['pc'] == tick_pc:
            marks['tick_enter' if kind == 'enter' else 'tasks_tick'].append(at)
    # Each segment is charged to the account of the first charge at or after its end.
    accounts = []
    j = 0
    for i in range(len(segs)):
        while j < len(charges) and charges[j][0] < i + 1:
            j += 1
        accounts.append(charges[j][1] if j < len(charges) else account)
    names = kernel_thread_names(raw, kernel)
    return segs, accounts, marks, counts, users, names


def collinear(a, b):
    return a[2] * b[3] == a[3] * b[2]


def compact(segs, accounts, marks):
    """Joins neighbouring segments of one account that lie on one line of clock against instructions, except
    where a mark falls between them: the picture and every sum stay the same."""
    points = ('readings', 'read_end', 'ticks', 'switches', 'swaps', 'tick_enter', 'tasks_tick')
    keep = {b for key in points for b in marks[key]} | {b for b, _ in marks['requests']}
    out, acc, remap = [], [], {0: 0}
    for i, (s, a) in enumerate(zip(segs, accounts)):
        if out and acc[-1] == a and out[-1][1] == s[1] and i not in keep and collinear(out[-1], s):
            out[-1] = [s[0], s[1], out[-1][2] + s[2], out[-1][3] + s[3]]
        else:
            out.append(list(s))
            acc.append(a)
        remap[i + 1] = len(out)
    moved = {key: [remap[b] for b in marks[key]] for key in points}
    moved['requests'] = [[remap[b], m] for b, m in marks['requests']]
    return out, acc, moved


def table(text):
    """The Task Manager's list as rows of cells: its columns are tab stops."""
    rows = []
    for line in text.split('\n'):
        cells = [c for c in line.split('\t') if c]
        if len(cells) == 6:
            rows.append(dict(zip(('name', 'pid', 'threads', 'cpu', 'memory', 'state'), cells)))
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--build', type=Path, default=ROOT / 'build')
    parser.add_argument('--myemu', type=Path, default=trace.DEFAULT_MYEMU)
    parser.add_argument('--keep-raw', type=Path, help="also copy the emulator's own trace to this file")
    parser.add_argument('--no-speed', action='store_true', help='skip the run without the profiler that measures its speed')
    args = parser.parse_args()
    shared = importlib.util.spec_from_file_location('atlas_pages_record', HERE.parent / 'record.py')
    helpers = importlib.util.module_from_spec(shared)
    shared.loader.exec_module(helpers)

    began = time.monotonic()
    out = HERE / 'data'
    with tempfile.TemporaryDirectory(prefix='atlas-cpu-time-') as temporary:
        run = trace.copy_build(args.build, Path(temporary))
        programs = trace.load_programs(run)
        shots = {}
        raw_path, dom, window, steps, truncated = record_run(args, run, programs, shots)
        speed = [] if args.no_speed else speed_run(args, run)
        if args.keep_raw:
            shutil.copyfile(raw_path, args.keep_raw)
        raw = json.loads(raw_path.read_text(encoding='utf-8'))
        build = trace.build_info(run, programs)
        out.mkdir(parents=True, exist_ok=True)
        for old in out.glob('reading-*.png'):
            old.unlink()
        files = {}
        for n, path in sorted(shots.items()):
            picture = pictures.crop(pictures.read(path), window.x, window.y, window.width, SHOT_HEIGHT * 2)
            pictures.write(helpers.halve(picture), out / f'reading-{n}.png')
            files[n] = f'reading-{n}.png'
            path.unlink()

    segs, accounts, marks, counts, users, names = segments(raw, programs)
    segs, accounts, marks = compact(segs, accounts, marks)
    # The accounts, in the order the lanes are drawn: idle, the OS's own threads, then each process.
    keys = sorted({a for a in accounts if a is not None} | {s[0] for s in segs if s[0] >= 0})
    lanes = [{'key': 'idle', 'name': 'idle', 'label': '誰も走っていない（idle）', 'layer': 'idle', 'row': None}]
    for t in sorted(keys, key=lambda t: (t in users, t)):
        if t in users:
            lanes.append({'key': f't{t}', 'name': users[t], 'label': users[t], 'layer': 'app', 'row': users[t], 'thread': t})
        else:
            run_name = names.get(t, '')
            lanes.append({'key': f't{t}', 'name': run_name or f'スレッド {t}',
                          'label': KERNEL_THREADS.get(run_name, run_name or f'カーネルのスレッド {t}'),
                          'layer': 'os', 'row': 'MyOS', 'thread': t})
    index = {lane.get('thread'): i for i, lane in enumerate(lanes)}
    index[None] = 0
    nodes = {n.get('testId'): n for n in dom['nodes'] if n.get('testId')}
    shown_cpu = [int(v) for v in nodes['cpu-graph']['text'].split()] if nodes.get('cpu-graph') else []
    fills = marks['readings']
    # The graph's last share is the last reading's, and the trace ends just after a reading was shown.
    aligned = shown_cpu[-len(fills):] if fills else []
    # Picture n was kept after the n-th Tasks.tick the trace saw return: the reading is the last PROC_STATS
    # before that return.
    by_reading = {}
    for n, file in files.items():
        if n <= len(marks['tasks_tick']):
            end = marks['tasks_tick'][n - 1]
            before = [i for i, b in enumerate(fills) if b <= end]
            if before:
                by_reading[before[-1]] = file
    date = datetime.datetime.now().astimezone().isoformat(timespec='seconds')
    data = {
        'title': 'Task Manager が開いた机で、CPU の時間がどこへ行ったか', 'date': date, 'sources': build['sources'],
        'constants': constants(),
        'run': {'steps': steps, 'truncated': truncated, 'events': len(raw['events']), 'started': raw['started'],
                'text': TEXT, 'drag': [DRAG_STEPS, DRAG_STEP],
                # Millions of instructions a second, fastest first: 100 ms samples of a run without the profiler.
                'unprofiled_mips': [round(v, 2) for v in speed[:8]]},
        'lanes': lanes,
        'seg': {
            'a': [index[a] for a in accounts],
            'k': [s[1] for s in segs],
            'c': [s[2] for s in segs],
            'i': [s[3] for s in segs],
        },
        'marks': marks,
        'counts': counts,
        'shown': {
            'cpu': aligned, 'cpu_label': nodes.get('cpu-share', {}).get('text'),
            'list': table(nodes.get('process-list', {}).get('text', '')),
            'summary': nodes.get('tasks-summary', {}).get('text'),
            'shots': {str(i): f for i, f in sorted(by_reading.items())},
        },
    }
    (out / 'trace.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'wrote {out / "trace.json"} ({len(segs)} segments, {len(marks["readings"])} readings, '
          f'{len(files)} pictures) in {time.monotonic() - began:.0f} s')


if __name__ == '__main__':
    main()
