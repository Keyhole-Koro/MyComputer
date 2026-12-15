"""第 13 章「やってみる」: ping 10.0.0.2 from A, with B given the MAC address you choose.

    python3 docs/atlas/pages/learn-network/try_ping.py                            # B is 02:00:00:00:00:03: nobody is 10.0.0.2
    python3 docs/atlas/pages/learn-network/try_ping.py --mac 02:00:00:00:00:02    # B as `make run-net` starts it

Boots A (02:00:00:00:00:01, 10.0.0.1) and B on copies of build/disk.img, wired to each other over two free
127.0.0.1 ports, as `make run-net` wires them, with each card's capture on. Types `ping -c 1 10.0.0.2` into A's
Terminal, waits for it to end, and prints what A's Terminal showed and what `tcpdump -r <A's capture> -n -e` reads
(tcpdump, if it is installed). The machines' disks and captures go under build/tmp/learn-network/try/; the build's
disk is only read. Needs `make build` first. About 10 seconds.

While the ping runs, nothing looks at A's screen: the guest runs only while a control request is served, so a look
(a DOM snapshot, whose answer this side then reads) would stop it for a moment, and a timer that stood still for more
than 32 ticks counts them as one (runtime/MyEmulator/src/machine/timer.rs). A's capture says when the ping is over:
no new frame for QUIET_S seconds. Then the Terminal is read. A's emulator keeps a timeline meanwhile
(A.timeline.json beside the captures): between two frames A sent, how long its CPU worked (the time not in WFI), the
instructions it retired and the timer interrupts that came.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True
import lab  # noqa: E402

WORK = lab.WORK / 'try'
QUIET_S = 1.5   # no new frame in A's capture for this long: the ping is over


def wait_quiet(pcap: Path, timeout: float = 30.0) -> None:
    """Until the capture has frames and has had no new one for QUIET_S seconds (reading the file runs nothing)."""
    deadline = time.time() + timeout
    seen, since = 0, time.time()
    while time.time() < deadline:
        n = len(lab.pcap_records(pcap))
        if n != seen:
            seen, since = n, time.time()
        elif seen and time.time() - since > QUIET_S:
            return
        time.sleep(0.05)


def between_sends(path: Path) -> list[dict]:
    """From A's timeline: for each two frames A sent in a row ('net tx' marks), the wall time between them, the part
    of it the CPU worked (not in WFI), the instructions retired, the timer interrupts in it (ms after the first), and
    its longest stretch of work: [from ms, to ms, timer interrupts in it, the stages the guest marked in it]."""
    events = [e for e in json.loads(path.read_text())['traceEvents'] if e.get('ph') != 'M']
    sends = [e for e in events if e['name'] == 'net tx']
    idle = [(e['ts'], e['ts'] + e['dur']) for e in events if e['name'] == 'idle (WFI)']
    timer = [e['ts'] for e in events if e['name'] == 'irq timer']
    marks = [(e['ts'], e['name']) for e in events if e['ph'] == 'B' and e.get('tid') == 1]   # the guest's own stages
    out = []
    for a, b in zip(sends, sends[1:]):
        lo, hi = a['ts'], b['ts']
        waited = sum(max(0.0, min(hi, y) - max(lo, x)) for x, y in idle)
        # the stretches the CPU worked without a WFI between: [from ms, to ms, timer interrupts in it]
        stretches, at = [], lo
        for x, y in sorted(idle):
            if y <= lo or x >= hi:
                continue
            if x > at:
                stretches.append([at, x])
            at = max(at, y)
        if at < hi:
            stretches.append([at, hi])
        worked = [[round((x - lo) / 1000, 3), round((y - lo) / 1000, 3), sum(1 for t in timer if x <= t <= y),
                   sorted({name for t, name in marks if x <= t <= y})] for x, y in stretches]
        out.append({'ms': round((hi - lo) / 1000, 3), 'busy_ms': round((hi - lo - waited) / 1000, 3),
                    'instrs': b['args']['instrs'] - a['args']['instrs'],
                    'timer_ms': [round((t - lo) / 1000, 3) for t in timer if lo < t < hi],
                    'longest': max(worked, key=lambda w: w[1] - w[0], default=None)})
    return out


def run(mac_b: str = '02:00:00:00:00:03', line: str = 'ping -c 1 10.0.0.2', quiet: bool = False) -> dict:
    """A pings, B has `mac_b`: what A's Terminal showed for `line`, and A's capture as tcpdump reads it."""
    began = time.time()
    WORK.mkdir(parents=True, exist_ok=True)
    disks = {name: lab.copy_disk(lab.BUILD / 'disk.img', WORK / f'{name}.img') for name in 'AB'}
    pcaps = {name: WORK / f'{name}.pcap' for name in 'AB'}
    port_a, port_b = lab.e2e.free_ports(2)
    machines = {}
    try:
        machines['A'] = lab.boot('A', disks['A'], port_a, port_b, lab.A_MAC, pcap=pcaps['A'])
        machines['B'] = lab.boot('B', disks['B'], port_b, port_a, mac_b, pcap=pcaps['B'])
        for machine in machines.values():
            machine.focus_terminal()
        lab.request(machines['A'], 'timeline.start', {})
        start = machines['A'].start(line)
        wait_quiet(pcaps['A'])
        lab.request(machines['A'], 'timeline.write', {'path': str(WORK / 'A.timeline.json')}, timeout=120)
        done = machines['A'].finish(start, line)
    finally:
        lab.close(machines, list(disks.values()))
    out = {'mac_b': mac_b, 'line': line, 'output': done.output, 'code': done.code,
           'tcpdump': lab.tcpdump(pcaps['A'], '-n', '-e'),
           'frames': [[round(t, 6), frame.hex()] for t, frame in lab.pcap_records(pcaps['A'])],
           'between': between_sends(WORK / 'A.timeline.json'),
           'seconds': round(time.time() - began)}
    if not quiet:
        print(f'A $ {line}')
        print(done.output, end='')
        print(f'[exit {done.code}]')
        if out['tcpdump'] is None:
            print('(tcpdump is not installed: the capture is in', pcaps['A'], ')')
        else:
            print(f'$ tcpdump -r {pcaps["A"].relative_to(lab.ROOT)} -n -e')
            print('\n'.join(out['tcpdump']))
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0], formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--mac', default='02:00:00:00:00:03', help="B's MAC address (02:00:00:00:00:02 is make run-net's)")
    args = ap.parse_args()
    run(args.mac)


if __name__ == '__main__':
    main()
