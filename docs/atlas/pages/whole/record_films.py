"""Records what the whole map's films play: one key, x typed into the Editor, as the system ran it.

MyProfiler's trace driver does the typing (tools/MyProfiler/myprofiler/trace.py): it boots the built system under
myemu, raises the Editor, clicks its text, types x and runs the system frame by frame until the Editor has its
replies and the screen shows them. The emulator logs every call meanwhile (all), every interrupt and every thread
switch. From that log this keeps, every address named:

- the stretch: who had the CPU when (bands), the interrupts with their causes and services, the frames presented;
- request: the Editor's request that put * in its title, from the call that made it to the frame that showed it:
  the Editor's calls around it, each syscall's kernel calls, the server's calls that carried it out, the waits;
- tick: the timer interrupt that gave the CPU back to the Editor while it waited for that request's reply: what
  the interrupted thread was running, each call the kernel made for it (depth, first and last instruction), the
  clock it charged, the slots it looked at, the switch and where the Editor went on;
- data/title-before.png, data/title-after.png: the Editor's title bar before the key and in that frame, halved.

Instructions count from the start of the trace; clock is the timer's: ticks << 8 plus 1/256ths of a tick.

    python3 docs/atlas/pages/whole/record_films.py               # about a minute
    python3 docs/atlas/pages/whole/record_films.py --keep DIR    # and keep the raw run in DIR
    python3 docs/atlas/pages/whole/record_films.py --raw DIR     # only re-read a kept run
"""
from __future__ import annotations

import argparse
import datetime
import json
import shutil
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / 'data'
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
sys.dont_write_bytecode = True
from myprofiler import pictures, session, trace  # noqa: E402

MYEMU = ROOT / 'runtime' / 'MyEmulator' / 'target' / 'release' / 'myemu'
LIMIT = 3_000_000      # events the emulator keeps at most
TYPED = 'x'
TITLE_BAR = 72         # screen pixels of the window's top kept as its title bar


def drive(programs, run, timeout=60.0):
    """Types x into the Editor with every call traced; leaves trace.json, frames/ and meta.json in run."""
    sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
    from mydomtester import MyOS, expect  # noqa: E402
    trace.thread_variable(run)
    flags = [*session.emulator_arguments(run, run / 'profile.json'), '--timer-interval', str(trace.TIMER_INTERVAL_US)]
    with MyOS.launch(run / 'firmware_linked.mbin', disk=run / 'disk.img', myemu_path=MYEMU, extra_args=flags) as os:
        expect(os.get_by_role('window', name='Editor')).to_be_visible()
        expect(os.get_by_role('window', name='Terminal')).to_be_visible()
        os.raise_window('Editor')
        os.get_by_test_id('editor-text').click()
        before = os.snapshot()
        settled = time.monotonic() + 2
        while time.monotonic() < settled:   # let the click's events play out
            after = os.snapshot()
            if after.revision == before.revision:
                break
            before = after
        window = trace.node(before, role='window', name='Editor')
        frames = run / 'frames'
        frames.mkdir()
        os._request('screen.screenshot', {'path': str(frames / 'before.png')})
        screen = pictures.read(frames / 'before.png')
        os._request('trace.start', {'all': True, 'interrupts': True, 'limit': LIMIT,
                                    'frames': {'x': 0, 'y': 0, 'width': screen.width, 'height': screen.height}})
        os._request('input.key.type', {'text': TYPED})
        follower = trace.Follower(os, programs)
        follower.read()
        deadline = time.monotonic() + timeout
        while not follower.settled() and time.monotonic() < deadline:
            os._request('screen.next_frame', {}, timeout=30)
            follower.read()
        if not follower.settled():
            print('warning: the Editor had not gone idle, or the screen had not shown its last request', file=sys.stderr)
        os._request('trace.stop', {})
        written = os._request('trace.write', {'path': str(run / 'trace.json'), 'frames': str(frames)}, timeout=120)
        shown = os.snapshot()
        after_window = trace.node(shown, role='window', name='Editor')
        meta = {
            'typed': TYPED,
            'title': {'before': window.text, 'after': after_window.text},
            'window': {'id': window.id, 'box': [window.bounds.x, window.bounds.y, window.bounds.width, window.bounds.height]},
            'frames': written.get('frames', 0),
        }
        if not meta['title']['after'].startswith('*'):
            raise SystemExit(f'the Editor never marked its title: {meta["title"]}')
    (run / 'meta.json').write_text(json.dumps(meta), encoding='utf-8')
    return meta


def named(raw, programs):
    """The log with every address named: one dict per event, i (instructions from the start), c (clock), t (thread),
    p (program), k (kind), f (function, for enter and exit, and the vector for irq), and by kind cause, trap,
    syscall, service, from, frame, u (unwound)."""
    kernel = programs['kernel']
    spaces = {s['space']: trace.identify(s, programs) for s in raw['spaces']}
    syscalls = trace.contract_enum(ROOT / 'contracts' / 'myos' / 'syscall.contract.mln', 'Syscall')
    services = trace.contract_enum(ROOT / 'contracts' / 'myos' / 'services.contract.mln', 'OsService')
    start = raw['started']['retired']
    out = []
    for e in raw['events']:
        kind, space = e['kind'], e['space']
        prog = 'kernel' if space == 0 else spaces.get(space, f'space {space:#x}')
        ev = {'i': e['retired'] - start, 'c': e['clock'], 't': e['thread'], 'p': prog, 'k': kind}
        if kind in ('enter', 'exit'):
            program = programs.get(prog)
            f = program.function_at(e['pc']) if program else None
            ev['f'] = f.name if f else f"{e['pc']:#010x}"
        elif kind == 'irq':
            vector = kernel.function_at(e['pc'])
            ev['f'] = vector.name if vector else hex(e['pc'])
            ev['cause'] = trace.cause_names(e['cause'])
            if e.get('trap'):
                ev['trap'] = trace.cause_names(e['trap'])[0]
            if 'syscall' in e:
                ev['syscall'] = syscalls.get(e['syscall'], e['syscall'])
                if ev['syscall'] == 'OS_CALL':
                    ev['service'] = services.get(e['arg'], e['arg'])
        elif kind == 'switch':
            ev['from'] = e['from']
        elif kind == 'swap':
            ev['frame'] = e.get('frame')
        if e.get('unwound'):
            ev['u'] = True
        out.append(ev)
    labels = trace.thread_labels(raw, [{'ev': ev['k'], 'program': ev['p'], 'thread': ev['t'], 'from': ev.get('from')} for ev in out],
                                 programs, spaces)
    return out, labels, spaces


def handlers(events):
    """Each interrupt's handler, as (index of the irq, index of the call to irq_resume that leaves it): the kernel's
    code from the vector until it pops a frame, the interrupted one or, after a switch, another thread's, and irets.
    The emulator's own iret event is not the end: it comes when the interrupted code resumes, which after a
    switch is later, or never in the trace."""
    out = []
    for n, ev in enumerate(events):
        if ev['k'] == 'irq':
            end = next((m for m in range(n + 1, len(events)) if events[m]['k'] == 'enter' and events[m].get('f') == 'irq_resume'
                        and events[m]['p'] == 'kernel'), None)
            out.append((n, end))
    return out


def calls_in(events, a, b, base, keep=lambda n: True):
    """The calls between events a and b (b included) that keep(event index) takes, as [function, depth, first, last]
    with instructions counted from base; a call still open at b ends at b. Depth counts from the first call seen."""
    out, open_ = [], []
    for n in range(a, b + 1):
        ev = events[n]
        if ev['k'] == 'enter' and keep(n):
            # irq_trampoline returns with the stack 48 bytes lower (the frame it pushed), so the log never sees it
            # return: it has ended when the next call starts
            if open_ and out[open_[-1]][0] == 'irq_trampoline':
                out[open_.pop()][3] = ev['i'] - base
            open_.append(len(out))
            out.append([ev['f'], len(open_) - 1, ev['i'] - base, None])
        elif ev['k'] == 'exit' and keep(n):
            for j in range(len(open_) - 1, -1, -1):
                if out[open_[j]][0] == ev['f']:
                    for k in open_[j:]:
                        out[k][3] = ev['i'] - base
                    del open_[j:]
                    break
    end = events[b]['i'] - base
    for k in open_:
        out[k][3] = end
    # After a switch the current thread is the next one, and the log does not see the calls made before it return
    # (reschedule, tick): they have ended when the dispatcher goes on, with irq.leave_handler, at its own depth.
    enter = next((c for c in out if c[0] == 'irq.enter_handler'), None)
    leave = next((c for c in reversed(out) if c[0] == 'irq.leave_handler'), None)
    if enter and leave and leave[1] != enter[1]:
        at = out.index(leave)
        for c in out[:at]:
            if c[1] >= enter[1] and c[3] > leave[2]:
                c[3] = leave[2]
        for c in out[at:]:
            if c[0] in ('irq.leave_handler', 'irq_resume'):
                c[1] = enter[1]
    return out


def record(raw, meta, programs):
    events, labels, spaces = named(raw, programs)
    hs = handlers(events)
    inside = [False] * len(events)
    for a, b in hs:
        for n in range(a, (b if b is not None else len(events) - 1) + 1):
            inside[n] = True
    # every thread's own stack, just before each event that matters
    start = {}
    for st in raw['stacks']:
        names = []
        for fr in st['frames']:
            prog = programs.get('kernel' if fr['space'] == 0 else spaces.get(fr['space'], ''))
            f = prog.function_at(fr['pc']) if prog else None
            if f:
                names.append(f.name)
        start[st['thread']] = names
    cur = {t: list(v) for t, v in start.items()}
    stack_before = {}
    want = {a for a, _ in hs} | {b for _, b in hs if b is not None}
    for n, ev in enumerate(events):
        if n in want:
            stack_before[n] = {t: list(v) for t, v in cur.items()}
        if inside[n] or ev['k'] not in ('enter', 'exit'):
            continue
        st = cur.setdefault(ev['t'], [])
        if ev['k'] == 'enter':
            st.append(ev['f'])
        elif ev['f'] in st:
            del st[len(st) - 1 - st[::-1].index(ev['f']):]
        else:
            pass
    def own(stack):
        if 'irq_dispatch.entry' in stack:
            stack = stack[len(stack) - 1 - stack[::-1].index('irq_dispatch.entry') + 1:]
        return [x for x in stack if x not in ('thread.set_current_slot', 'irq_resume', 'irq_dispatch.entry')]
    stack_before = {n: {t: own(v) for t, v in s.items()} for n, s in stack_before.items()}
    end = events[-1]['i']
    # who had the CPU: the thread after each switch
    bands, t0, since = [], events[0]['t'], 0
    for ev in events:
        if ev['k'] == 'switch' and ev['t'] != t0:
            bands.append([since, ev['i'], t0])
            t0, since = ev['t'], ev['i']
    bands.append([since, end, t0])
    irqs = []
    for a, b in hs:
        ev = events[a]
        x = {'at': ev['i'], 'end': events[b]['i'] if b is not None else None, 'thread': ev['t'], 'cause': ev['cause']}
        for key in ('syscall', 'service', 'trap'):
            if key in ev:
                x[key] = ev[key]
        sw = next((events[n] for n in range(a, b if b is not None else len(events)) if events[n]['k'] == 'switch'), None)
        if sw:
            x['switch'] = [sw['i'], sw['from'], sw['t']]
        irqs.append(x)
    swaps = [[ev['i'], ev.get('frame')] for ev in events if ev['k'] == 'swap']

    editor = next(int(t) for t, label in labels.items() if label == 'editor')
    # --- the request that put * in the title: the OS_CALL REQUEST made inside elements.Window_title
    req_n = None
    for a, b in hs:
        ev = events[a]
        if ev.get('service') == 'REQUEST' and ev['t'] == editor and 'elements.Window_title' in stack_before[a].get(editor, []):
            req_n = (a, b)
            break
    if req_n is None:
        raise SystemExit('no REQUEST under elements.Window_title in the trace')
    ra, rb = req_n
    # the Editor's own calls from Window_title's start to its end
    wt_start = max(n for n in range(ra) if events[n]['k'] == 'enter' and events[n]['f'] == 'elements.Window_title' and events[n]['t'] == editor)
    wt_end = next(n for n in range(rb, len(events)) if events[n]['k'] == 'exit' and events[n]['f'] == 'elements.Window_title' and not inside[n])
    base = events[ra]['i']
    app = calls_in(events, wt_start, wt_end, base, keep=lambda n: events[n]['p'] == 'editor')
    # each interrupt in that stretch, with its kernel calls
    stretch = []
    for a, b in hs:
        if wt_start <= a <= wt_end:
            ev = events[a]
            x = {'at': ev['i'] - base, 'end': (events[b]['i'] - base) if b is not None else None, 'thread': ev['t'], 'cause': ev['cause'],
                 'calls': calls_in(events, a, b if b is not None else len(events) - 1, ev['i'], keep=lambda n: events[n]['p'] == 'kernel')}
            for key in ('syscall', 'service'):
                if key in ev:
                    x[key] = ev[key]
            sw = next((events[n] for n in range(a, b if b is not None else len(events)) if events[n]['k'] == 'switch'), None)
            if sw:
                x['switch'] = [sw['i'] - base, sw['from'], sw['t']]
            stretch.append(x)
    # the server: the first set_text after this request was queued, with the calls around it
    submit = next(n for n in range(ra, rb) if events[n]['k'] == 'exit' and events[n]['f'] == 'request_channel.submit')
    st_n = next(n for n in range(submit, len(events)) if events[n]['k'] == 'enter' and events[n]['f'] == 'ui_protocol.set_text' and not inside[n])
    server = events[st_n]['t']
    recv = max(n for n in range(submit, st_n) if events[n]['k'] == 'enter' and events[n]['f'] == 'ipc.recv' and events[n]['t'] == server)
    serve_start = max((n for n in range(submit, recv) if events[n]['k'] == 'enter' and events[n]['f'] == 'request_channel.serve' and events[n]['t'] == server), default=recv)
    told = next(n for n in range(st_n, len(events)) if events[n]['k'] == 'exit' and events[n]['f'] == 'scheduler.notify_pid' and events[n]['t'] == server)
    served = calls_in(events, serve_start, told, base, keep=lambda n: events[n]['t'] == server and not inside[n])
    shown = next((ev for ev in events[told:] if ev['k'] == 'swap'), None)
    # what the server did with the CPU from when it got it (the Editor went to wait) until it gave it back: its own
    # calls, the long ones, and the frames it presented
    got = next(n for n in range(rb, len(events)) if events[n]['k'] == 'switch' and events[n]['t'] == server)
    back = next(n for n in range(told, len(events)) if events[n]['k'] == 'switch' and events[n]['t'] == editor)
    run_calls = calls_in(events, got, back, base, keep=lambda n: events[n]['t'] == server and not inside[n])
    server_run = {'from': events[got]['i'] - base, 'to': events[back]['i'] - base,
                  'calls': [c for c in run_calls if c[1] <= 1 and c[3] - c[2] >= 400],
                  'swaps': [[ev['i'] - base, ev.get('frame')] for ev in events[got:back] if ev['k'] == 'swap']}
    request = {
        'at': base, 'thread': editor, 'server': server,
        'stack': stack_before[ra][editor],
        'span': [events[wt_start]['i'] - base, events[wt_end]['i'] - base],
        'app': app, 'interrupts': stretch, 'served': served,
        'set_text': events[st_n]['i'] - base, 'server_run': server_run,
        'swap': [shown['i'] - base, shown.get('frame')] if shown else None,
    }
    # --- the tick: the timer interrupt in that stretch that switched to the Editor
    tick_n = next(((a, b) for a, b in hs if wt_start <= a <= wt_end and 'timer' in events[a]['cause']
                   and any(events[n]['k'] == 'switch' and events[n]['t'] == editor for n in range(a, b or a))), None)
    if tick_n is None:
        tick_n = next((a, b) for a, b in hs if 'timer' in events[a]['cause'] and b is not None
                      and any(events[n]['k'] == 'switch' for n in range(a, b)))
    ta, tb = tick_n
    tev = events[ta]
    sw = next(events[n] for n in range(ta, tb) if events[n]['k'] == 'switch')
    charge = next(events[n] for n in range(ta, tb) if events[n]['k'] == 'enter' and events[n]['f'] == 'scheduler.charge_elapsed')
    last_charge = max((n for n in range(ta) if events[n]['k'] == 'enter' and events[n]['f'] == 'scheduler.charge_elapsed'), default=None)
    fnr = [n for n in range(ta, tb) if events[n]['k'] == 'enter' and events[n].get('f') == 'thread.runnable']
    band = next(b for b in bands if b[0] <= tev['i'] < b[1] or (b[0] <= tev['i'] and b[1] == tev['i']))
    tick = {
        'at': tev['i'], 'clock': tev['c'], 'from': tev['t'], 'to': sw['t'], 'switch': sw['i'] - tev['i'],
        'iret': events[tb]['i'] - tev['i'],
        'running': stack_before[ta].get(tev['t'], []),
        'resumes': stack_before[tb].get(sw['t'], []),
        'calls': calls_in(events, ta, tb, tev['i'], keep=lambda n: events[n]['p'] == 'kernel'),
        'charge': {'now': charge['c'], 'last': events[last_charge]['c'] if last_charge is not None else None,
                   'last_at': events[last_charge]['i'] if last_charge is not None else None},
        'runnable': len(fnr),
        'ran': tev['i'] - band[0], 'ran_from': band[0],
    }
    seats = {}
    for st in raw['stacks']:
        if st['thread'] < 0:
            continue
        names, progs = [], set()
        for fr in st['frames']:
            pname = 'kernel' if fr['space'] == 0 else spaces.get(fr['space'], '')
            if fr['space']:
                progs.add(pname)
            prog = programs.get(pname)
            for pc in (fr['return'], fr['pc']):
                f = prog.function_at(pc) if (prog and pc is not None) else None
                if f and (not names or names[-1] != f.name):
                    names.append(f.name)
        runs = [x for x in names if x.endswith('.run')]
        # its own calls, up to where it stopped: the frames below the handler it is parked in
        cut = names.index('irq_dispatch.entry') if 'irq_dispatch.entry' in names else len(names)
        own = [x for x in names[:cut] if x not in ('thread.set_current_slot', 'irq_resume', 'thread.init')]
        seats[str(st['thread'])] = {'program': ' / '.join(sorted(progs)) or ('kernel: ' + runs[0] if runs else 'kernel'),
                                    'stack': own, 'ran': any(ev['t'] == st['thread'] for ev in events)}
    return {
        'bands': bands, 'irqs': irqs, 'swaps': swaps, 'end': end, 'threads': labels, 'seats': seats,
        'request': request, 'tick': tick,
    }, events


def halve(picture):
    rows = []
    for y in range(0, picture.height - 1, 2):
        row = picture.rows[y]
        rows.append(bytes(row[x * 3:x * 3 + 3][c] for x in range(0, picture.width - 1, 2) for c in range(3)))
    return pictures.Picture(len(rows[0]) // 3, len(rows), rows)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--build', type=Path, default=ROOT / 'build')
    ap.add_argument('--keep', type=Path, help='keep the raw run (trace.json, frames/, meta.json) here')
    ap.add_argument('--raw', type=Path, help='only re-read a run kept with --keep')
    args = ap.parse_args()
    with tempfile.TemporaryDirectory(prefix='whole-films-') as tmp:
        if args.raw:
            run = args.raw
            programs = trace.load_programs(args.build)
            build = trace.build_info(args.build, programs)
        else:
            run = trace.copy_build(args.build, Path(tmp))
            programs = trace.load_programs(run)
            drive(programs, run)
            build = trace.build_info(run, programs)
            if args.keep:
                args.keep.mkdir(parents=True, exist_ok=True)
                for name in ('trace.json', 'meta.json'):
                    shutil.copyfile(run / name, args.keep / name)
                shutil.copytree(run / 'frames', args.keep / 'frames', dirs_exist_ok=True)
        raw = json.loads((run / 'trace.json').read_text(encoding='utf-8'))
        meta = json.loads((run / 'meta.json').read_text(encoding='utf-8'))
        out, events = record(raw, meta, programs)
        out = {
            'title': 'x を Editor に打った 1 回：タイトルの要求と、CPU を Editor に返したタイマー割り込み',
            'date': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
            'sources': build['sources'], 'timer_interval_us': trace.TIMER_INTERVAL_US,
            'typed': meta['typed'], 'title_text': meta['title'], 'window': meta['window'],
            'truncated': raw.get('truncated', False), 'events': len(events), **out,
        }
        x, y, w, _ = meta['window']['box']
        before = pictures.crop(pictures.read(run / 'frames' / 'before.png'), x, y, w, TITLE_BAR)
        swap = out['request']['swap']
        if swap and swap[1] is not None:
            after = pictures.crop(pictures.read(run / 'frames' / f'frame-{swap[1]}.png'), x, y, w, TITLE_BAR)
            pictures.write(halve(after), OUT / 'title-after.png')
        pictures.write(halve(before), OUT / 'title-before.png')
    (OUT / 'films.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    r, t = out['request'], out['tick']
    print(f"wrote {OUT / 'films.json'}: {len(events)} events over {out['end']:,} instructions; "
          f"request at {r['at']:,} ({len(r['app'])} app calls, {len(r['interrupts'])} interrupts, {len(r['served'])} server calls); "
          f"tick at {t['at']:,} from {out['threads'].get(str(t['from']))} to {out['threads'].get(str(t['to']))}, {len(t['calls'])} calls")


if __name__ == '__main__':
    main()
