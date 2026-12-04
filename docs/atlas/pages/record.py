"""Records what the hand-drawn pages beside this file show, from the built system (make atlas-pages).

paint/data/calls.json: every call the system made for one key, x typed into the Editor, until the Editor is
idle again and the screen shows what it asked for: a tree of the functions, with the instructions each spent
itself and with what it called, under the thread that ran it.

kernel/data/image.json: what kernel_linked.mbin is made of, read from its symbol map and line table: each
function's bytes under its source file, and each piece of data's bytes under the module that owns it.

screen/data: then the Task Manager is opened beside the Editor and the Terminal, and the desktop is kept as
the emulator shows it (screen.png, halved to the UI's own pixels) with the DOM the automation bridge reads
(dom.json), and what the OS's own hit test answers at every HIT_STEP pixels of it: the node a click there
would reach.

The guest runs only while a control request is served; the waits here are `screen.next_frame` while the
calls are logged, so no DOM snapshot's work is among them.
"""
from __future__ import annotations

import argparse
import datetime
import json
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
from myprofiler import pictures, session, trace  # noqa: E402
from mydomtester import MyOS, expect  # noqa: E402
from apps_e2e_test import launch_app  # noqa: E402

TIMER_INTERVAL_US = 1000
SMALL = 0.0005   # a part below this share of its thread is folded into 「ほか」
HIT_STEP = 16    # UI pixels between the points the hit test is asked about


def layer_of(path):
    """The map's layer a source file belongs to (docs/atlas): app, lib, os or kernel."""
    if not path:
        return 'kernel'   # assembly: the boot code and the interrupt entry
    if path.startswith('system/MyOS/src/apps/'):
        return 'app'
    if path.startswith(('system/MyAppFramework/', 'toolchain/MyStdLib/')):
        return 'lib'
    if path.startswith('system/MyOS/'):
        return 'os'
    if path.startswith('system/MyKernel/'):
        return 'kernel'
    return 'other'


LAYERS: dict[str, str] = {}


def name_of(programs, spaces, space, pc):
    program = 'kernel' if space == 0 else spaces.get(space, '')
    function = programs[program].function_at(pc) if program in programs else None
    if not function:
        return f'{pc:#010x}'
    LAYERS.setdefault(function.name, layer_of(function.file))
    return function.name


def call_tree(raw, programs):
    """The trace as a tree: thread, then the calls on its stack, each with the instructions it took."""
    spaces = {s['space']: trace.identify(s, programs) for s in raw['spaces']}
    services = trace.contract_enum(ROOT / 'contracts' / 'myos' / 'services.contract.mln', 'OsService')
    syscalls = trace.contract_enum(ROOT / 'contracts' / 'myos' / 'syscall.contract.mln', 'Syscall')
    # The calls a thread was already in when the trace started name it, but they are not on its stack here: their
    # returns were not logged, so they would never come off. What runs in them before its next call is the
    # thread's own row.
    before = {stack['thread']: [name_of(programs, spaces, f['space'], f['pc']) for f in stack['frames']] for stack in raw['stacks']}
    stacks: dict[int, list[str]] = {}
    users = {}
    for e in raw['events']:
        if e['kind'] == 'enter' and e['space']:
            users.setdefault(e['thread'], spaces.get(e['space'], 'user'))

    def thread_name(t):
        if t == -1:
            return '何も走っていない（idle）'
        if t in users:
            return users[t]
        runs = [n for n in before.get(t, []) if n.endswith('.run')]
        return runs[0] if runs else f'スレッド {t}'

    root: dict = {}
    calls: dict = {}

    def node(path):
        at = root
        for name in path:
            at = at.setdefault(name, {})
        return at

    def add(path, n):
        if n > 0:
            key = tuple(path)
            calls.setdefault(key, [0, 0])[0] += n

    events = raw['events']
    started = raw['started']['retired']
    last = started
    thread = events[0]['thread'] if events else -1
    for e in events:
        stack = stacks.setdefault(thread, [])
        add([thread_name(thread), *stack], e['retired'] - last)
        last = e['retired']
        kind = e['kind']
        if kind == 'switch':
            thread = e['thread']
            continue
        stack = stacks.setdefault(e['thread'], [])
        if kind == 'enter':
            stack.append(name_of(programs, spaces, e['space'], e['pc']))
            calls.setdefault(tuple([thread_name(e['thread']), *stack]), [0, 0])[1] += 1
        elif kind == 'exit':
            name = name_of(programs, spaces, e['space'], e['pc'])
            if name in stack:
                while stack and stack.pop() != name:
                    pass
        elif kind == 'irq':
            causes = trace.cause_names(e['cause'])
            if 'syscall' in e:
                call = syscalls.get(e['syscall'], e['syscall'])
                label = f'OS_CALL({services.get(e.get("arg"), e.get("arg"))})' if call == 'OS_CALL' else f'syscall {call}'
            else:
                label = '割り込み：' + '+'.join(causes)
            stack.append('⏎ ' + label)
            calls.setdefault(tuple([thread_name(e['thread']), *stack]), [0, 0])[1] += 1
        elif kind == 'iret':
            while stack and not stack.pop().startswith('⏎ '):
                pass
    # Build the nested tree with totals.
    for path in calls:
        node(path)

    def build(name, path, at):
        own, count = calls.get(tuple(path), [0, 0])
        kids = [build(k, path + [k], v) for k, v in at.items()]
        total = own + sum(k['v'] for k in kids)
        out = {'n': name, 'v': total, 's': own}
        if name in LAYERS:
            out['l'] = LAYERS[name]
        elif name.startswith('⏎ '):
            out['l'] = 'kernel'
        if count:
            out['k'] = count
        if kids:
            out['c'] = sorted(kids, key=lambda k: -k['v'])
        return out

    threads = [build(name, [name], at) for name, at in root.items()]
    whole = {'n': 'x を 1 回打った', 'v': sum(t['v'] for t in threads), 's': 0, 'c': sorted(threads, key=lambda t: -t['v'])}

    def fold(t, of):
        kids = t.get('c', [])
        keep = [k for k in kids if k['v'] >= of * SMALL]
        rest = [k for k in kids if k['v'] < of * SMALL]
        if rest:
            keep.append({'n': f'ほか {len(rest)} 個', 'v': sum(k['v'] for k in rest), 's': sum(k['v'] for k in rest), 'rest': True})
        if kids:
            t['c'] = keep
        for k in keep:
            fold(k, of)
    fold(whole, whole['v'])
    return whole


def kernel_image(build):
    """kernel_linked.mbin as files of functions and modules of data, each with its bytes."""
    image = build / 'kernel_linked.mbin'
    program = trace.Program('kernel', [image])
    low, high = program.ranges[0]
    starts = [pc for pc in program.starts if low <= pc < high]
    files: dict[str, list] = {}
    for i, pc in enumerate(starts):
        size = (starts[i + 1] if i + 1 < len(starts) else high) - pc
        f = program.functions[pc]
        files.setdefault(f.file, []).append([f.name, size])
    owner = {}
    for f in program.functions.values():
        if '.' in f.name and f.file:
            owner.setdefault(f.name.split('.')[0], f.file)
    symbols = []
    data = None
    for line in image.with_name(image.name + '.map').read_text(encoding='utf-8').splitlines():
        if line.startswith('# data:'):
            a, b = line.split(':', 1)[1].split('(')[0].split('..')
            data = (int(a, 16), int(b, 16))
        elif line.startswith('0x'):
            address, _, symbol = line.partition(' ')
            symbols.append((int(address, 16), symbol))
    symbols.sort()
    pieces = []
    inside = [(a, s) for a, s in symbols if data and data[0] <= a < data[1]]
    for i, (a, symbol) in enumerate(inside):
        size = (inside[i + 1][0] if i + 1 < len(inside) else data[1]) - a
        name, module = symbol, ''
        if trace.PRIVATE_MARK in symbol:
            name, _, tag = symbol.partition(trace.PRIVATE_MARK)
            module = tag.strip('[]').split(':')[0]
        pieces.append([name, module, layer_of(owner.get(module, '')) if module in owner else 'other', size])
    return {
        'title': 'kernel_linked.mbin の中身', 'image': image.name,
        'sources': trace.build_info(build, trace.load_programs(build))['sources'],
        'text': [low, high], 'data': list(data) if data else None,
        'files': [{'path': path or '(アセンブリ)', 'layer': layer_of(path), 'functions': sorted(fs, key=lambda x: -x[1])}
                  for path, fs in sorted(files.items())],
        'pieces': sorted(pieces, key=lambda x: -x[3]),
    }


def halve(picture):
    """The picture at half its size, each pixel the mean of four: the UI draws at twice its own pixels."""
    rows = []
    w = picture.width // 2
    for y in range(0, picture.height - 1, 2):
        a, b = picture.rows[y], picture.rows[y + 1]
        row = bytearray(w * 3)
        for i in range(w * 3):
            c = (i // 3) * 6 + i % 3
            row[i] = (a[c] + a[c + 3] + b[c] + b[c + 3] + 2) >> 2
        rows.append(bytes(row))
    return pictures.Picture(w, len(rows), rows)


def record(args):
    with tempfile.TemporaryDirectory(prefix='atlas-pages-') as temporary:
        run = trace.copy_build(args.build, Path(temporary))
        programs = trace.load_programs(run)
        trace.thread_variable(run)
        flags = [*session.emulator_arguments(run, run / 'profile.json'), '--timer-interval', str(TIMER_INTERVAL_US)]
        with MyOS.launch(run / 'firmware_linked.mbin', disk=run / 'disk.img', myemu_path=args.myemu, extra_args=flags) as os:
            expect(os.get_by_role('window', name='Editor')).to_be_visible()
            expect(os.get_by_role('window', name='Terminal')).to_be_visible()
            os.raise_window('Editor')
            os.get_by_test_id('editor-text').click()
            before = os.snapshot()
            settled = time.monotonic() + 2
            while time.monotonic() < settled:
                after = os.snapshot()
                if after.revision == before.revision:
                    break
                before = after

            # every call, for one key
            os._request('trace.start', {'watch': [], 'all': True, 'interrupts': True, 'limit': 4_000_000})
            os._request('input.key.type', {'text': 'x'})
            follower = trace.Follower(os, programs)
            follower.read()
            deadline = time.monotonic() + 120
            while not follower.settled() and time.monotonic() < deadline:
                os._request('screen.next_frame', {}, timeout=60)
                follower.read()
            os._request('trace.stop', {})
            raw_path = run / 'calls.json'
            written = os._request('trace.write', {'path': str(raw_path)}, timeout=600)
            print(f'{written["events"]} events{" (cut short)" if written.get("truncated") else ""}')

            # the desktop with the Task Manager open
            launch_app(os, 'Task Manager')
            expect(os.get_by_role('window', name='Task Manager')).to_be_visible()
            for _ in range(30):   # let it take a few readings
                os._request('screen.next_frame', {}, timeout=60)
            os.raise_window('Editor')
            os.snapshot()
            dom = os._request('dom.snapshot', {})
            os._request('screen.screenshot', {'path': str(run / 'screen.png')})
            width, height = pictures.read(run / 'screen.png').width // 2, pictures.read(run / 'screen.png').height // 2
            cols, rows = width // HIT_STEP, height // HIT_STEP
            started = time.monotonic()
            hits = [os._hit_test((c * HIT_STEP + HIT_STEP // 2) * 2, (r * HIT_STEP + HIT_STEP // 2) * 2)
                    for r in range(rows) for c in range(cols)]
            print(f'{len(hits)} hit tests in {time.monotonic() - started:.0f} s')
        raw = json.loads(raw_path.read_text(encoding='utf-8'))
        tree = call_tree(raw, programs)
        build = trace.build_info(run, programs)
        screen = halve(pictures.read(run / 'screen.png'))
    date = datetime.datetime.now().astimezone().isoformat(timespec='seconds')
    paint = HERE / 'paint' / 'data'
    paint.mkdir(parents=True, exist_ok=True)
    (paint / 'calls.json').write_text(json.dumps({
        'title': 'Editor で「x」を打った 1 回の、すべての呼び出し', 'date': date, 'sources': build['sources'],
        'events': written['events'], 'truncated': bool(written.get('truncated')), 'tree': tree,
    }, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'wrote {paint / "calls.json"} ({tree["v"]:,} instructions)')
    shot = HERE / 'screen' / 'data'
    shot.mkdir(parents=True, exist_ok=True)
    pictures.write(screen, shot / 'screen.png')
    (shot / 'dom.json').write_text(json.dumps({
        'title': 'Task Manager を開いて、Editor に x を打ったあとのデスクトップ', 'date': date, 'sources': build['sources'],
        'scale': 2, 'revision': dom.get('revision'), 'nodes': dom['nodes'],
        'hits': {'step': HIT_STEP, 'cols': cols, 'rows': rows, 'ids': hits},
    }, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'wrote {shot / "dom.json"} ({len(dom["nodes"])} nodes) and screen.png ({screen.width}x{screen.height})')


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--build', type=Path, default=ROOT / 'build')
    parser.add_argument('--myemu', type=Path, default=trace.DEFAULT_MYEMU)
    parser.add_argument('--only', choices=('run', 'kernel'), help='only the run (paint, screen) or only the image (kernel)')
    args = parser.parse_args()
    if args.only != 'run':
        out = HERE / 'kernel' / 'data'
        out.mkdir(parents=True, exist_ok=True)
        image = kernel_image(args.build)
        (out / 'image.json').write_text(json.dumps(image, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
        print(f'wrote {out / "image.json"} ({sum(len(f["functions"]) for f in image["files"])} functions in {len(image["files"])} files, {len(image["pieces"])} pieces of data)')
    if args.only != 'kernel':
        record(args)


if __name__ == '__main__':
    main()
