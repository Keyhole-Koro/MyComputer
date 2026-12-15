"""第 13 章: the receive livelock, measured. One machine, a flood of frames from this script, and the kernel's tick
count read while it lasts.

    python3 docs/atlas/pages/learn-network/flood.py          # the kernel as `make build` built it
    python3 docs/atlas/pages/learn-network/flood.py --old    # drain_hw put back as it was before the fix

The machine is A (02:00:00:00:00:01, 10.0.0.1), booted on a copy of build/disk.img; its card's peer is this script.
After a few calm seconds a second process sends 60-byte frames to A as fast as it can (to the MAC address
02:00:00:00:00:07, so the stack drops each as "not for us"), then stops. Meanwhile this reads, every SAMPLE_S
seconds, the kernel's tick count (scheduler's g_irq_count) and idle time (g_idle_time), both from the kernel's map,
with memory.read, which runs nothing in the guest, and the instructions retired so far, which a 1 ms machine.run
answers. With the kernel as built, `ip` is typed in the middle of the flood and must finish.

--old builds a kernel of its own first: the sources the root pins, with net_device.drain_hw as it was before the
review (a frame the full ring has no room for is copied to a scratch buffer and lost, and the loop goes on while the
card holds frames) and pop() taking nothing from the card. Those sources, the kernel and the disk it boots go under
build/tmp/learn-network/old/; the checkout and the build are only read. Needs `make build` first. About 30 seconds.
"""
from __future__ import annotations

import argparse
import io
import json
import subprocess
import sys
import tarfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / '_course'))
sys.dont_write_bytecode = True
import lab  # noqa: E402

OLD = lab.WORK / 'old'
DRIVER = 'src/io/net.unsafe.mln'
NOT_US = bytes.fromhex('020000000007')      # a card on the link that is not A
HOST = bytes.fromhex('525400123456')

# drain_hw and pop() as they were before the fix (MyKernel's review, finding emu-1): what --old puts back.
NOW_DRAIN = '''        // Copying the frame anywhere but a slot would lose it, and would keep
        // this loop going for as long as a peer kept sending.
        if (g_count == SLOTS) { return; }
        i32 length = mem.read_word(NET_LEN_ADDR);
        i32 slot = (g_head + g_count) % SLOTS;
        // The card refuses only a buffer too small or outside RAM, which
        // these are not; if it did, the frame would stay at the head and
        // this loop would spin. Stop instead: the next frame retries.
        if (!command(CMD_RX, slot_address(slot), MAX_FRAME)) { return; }
        g_lengths[slot] = length;
        g_count++;
        g_counters.rx_frames++;
'''
OLD_DRAIN = '''        i32 length = mem.read_word(NET_LEN_ADDR);
        if (g_count < SLOTS) {
            i32 slot = (g_head + g_count) % SLOTS;
            if (!command(CMD_RX, slot_address(slot), MAX_FRAME)) { return; }
            g_lengths[slot] = length;
            g_count++;
            g_counters.rx_frames++;
        } else {
            // No room in the ring: copy the frame to a scratch buffer, and lose it.
            if (!command(CMD_RX, (i32)(&g_scratch[0]), MAX_FRAME)) { return; }
        }
'''
NOW_POP = '''    // The card raised the interrupt for such a frame once, while the ring
    // was full. Only a new frame would raise it again, and a full card takes
    // none.
    drain_hw();
'''
NOW_GLOBALS = 'u8 g_mac[8];\n'
OLD_GLOBALS = 'u8 g_mac[8];\nu8 g_scratch[1518];   // MAX_FRAME: where a frame goes that the ring has no room for\n'


def old_driver(text: str) -> str:
    """The pinned driver with drain_hw and pop() as they were before the fix."""
    for now, then in ((NOW_DRAIN, OLD_DRAIN), (NOW_POP, ''), (NOW_GLOBALS, OLD_GLOBALS)):
        if text.count(now) != 1:
            raise SystemExit(f'{DRIVER} no longer has the lines --old replaces; update flood.py:\n{now}')
        text = text.replace(now, then)
    return text


def build_old() -> tuple[Path, Path]:
    """The kernel with the old drain_hw, built from the pinned sources, and a disk that boots it: (disk, kernel)."""
    from excerpts import pins
    sys.path.insert(0, str(lab.ROOT))
    from tools.mkfs import BLOCK_SIZE, KERNEL_BLOCK, kernel_size_error
    repos = pins()
    mirror = OLD / 'src'
    if mirror.exists():
        subprocess.run(['rm', '-rf', str(mirror)], check=True)
    mirror.mkdir(parents=True)
    # the sources as the root pins them: its contracts and project file, and the kernel, OS, library and SDK
    for repo, paths in (('', ['contracts', 'mylang.toml']), ('system/MyKernel', []), ('system/MyOS', []),
                        ('toolchain/MyStdLib', []), ('system/MyAppFramework', [])):
        archive = subprocess.run(['git', '-C', str(lab.ROOT / repo), 'archive', repos[repo][0], *paths],
                                 check=True, capture_output=True).stdout
        target = mirror / repo
        target.mkdir(parents=True, exist_ok=True)
        tarfile.open(fileobj=io.BytesIO(archive)).extractall(target, filter='data')
    (mirror / 'runtime' / 'MyEmulator').mkdir(parents=True)   # mylang.toml names it; the kernel imports nothing there
    driver = mirror / 'system' / 'MyKernel' / DRIVER
    driver.write_text(old_driver(driver.read_text()))
    kernel = OLD / 'kernel_linked.mbin'
    subprocess.run([sys.executable, str(lab.ROOT / 'qa' / 'runners' / 'build_toolchain.py'),
                    str(mirror / 'system' / 'MyOS' / 'src' / 'boot' / 'stub.masm'),
                    str(mirror / 'system' / 'MyOS' / 'src' / 'boot' / 'main.unsafe.mln'),
                    '-o', str(kernel), '--build-dir', str(OLD / 'obj'), '--base', '0x00100000', '-j', '4'],
                   check=True, capture_output=True, cwd=lab.ROOT)
    image = kernel.read_bytes()
    if kernel_size_error(len(image)):
        raise SystemExit(kernel_size_error(len(image)))
    # the build's disk, with this kernel where the firmware loads it from (tools/mkfs.py: KERNEL_BLOCK)
    disk = lab.copy_disk(lab.BUILD / 'disk.img', OLD / 'disk.img')
    built = (lab.BUILD / 'kernel_linked.mbin').stat().st_size
    blocks = (max(len(image), built) + BLOCK_SIZE - 1) // BLOCK_SIZE
    with open(disk, 'r+b') as f:
        f.seek(KERNEL_BLOCK * BLOCK_SIZE)
        f.write(image.ljust(blocks * BLOCK_SIZE, b'\0'))
    if (len(image) + BLOCK_SIZE - 1) // BLOCK_SIZE != (built + BLOCK_SIZE - 1) // BLOCK_SIZE:
        raise SystemExit('the old kernel takes another number of blocks than the built one; use tools/mkfs.py')
    return disk, kernel


# The sender, a process of its own so that nothing here slows it: frames from 127.0.0.1:argv[1] to A's card on
# argv[2] as fast as it can for argv[3] seconds; it prints how many it sent.
FLOODER = f"""
import socket, sys, time
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.bind(('127.0.0.1', int(sys.argv[1])))
frame = bytes.fromhex('{(NOT_US + HOST).hex()}') + bytes([8, 0]) + bytes(46)
to, n, end = ('127.0.0.1', int(sys.argv[2])), 0, time.monotonic() + float(sys.argv[3])
while time.monotonic() < end:
    for _ in range(256):
        try:
            s.sendto(frame, to)
            n += 1
        except OSError:
            pass
print(n)
"""


SAMPLE_S = 0.5   # how often the tick count is read


def rates_of(samples: list) -> dict:
    """In each phase, from its first sample to its last: the ticks the kernel counted a second, the instructions the
    CPU retired a second (millions) and per tick, and the share of the time the scheduler was idle. The flood's first
    sample is taken as the flooder starts, before its frames arrive, so the flood's rates begin at its second."""
    out = {'ticks_per_s': {}, 'speed_m': {}, 'instrs_per_tick': {}, 'idle_share': {}}
    for phase in ('calm', 'flood', 'after'):
        s = [x for x in samples if x[2] == phase][1 if phase == 'flood' else 0:]
        if len(s) < 2:
            continue
        seconds, ticks, instrs = s[-1][0] - s[0][0], s[-1][1] - s[0][1], s[-1][3] - s[0][3]
        out['ticks_per_s'][phase] = round(ticks / seconds, 1)
        out['speed_m'][phase] = round(instrs / seconds / 1e6, 2)
        if ticks > 0:
            out['instrs_per_tick'][phase] = round(instrs / ticks)
            out['idle_share'][phase] = round(((s[-1][4] - s[0][4]) & 0xFFFFFFFF) / (ticks * 256), 3)
    return out


def run(old: bool = False, calm: float = 3.0, flood: float = 8.0, after: float = 4.0, quiet: bool = False) -> dict:
    """One machine flooded: the tick count before, during and after, and what the card and the stack counted. What
    this prints (quiet or not) is kept in the result's 'printed', line by line, for the chapter to show."""
    printed = []

    def say(*a) -> None:
        for line in ' '.join(str(x) for x in a).split('\n'):
            printed.append(line)
        if not quiet:
            print(*a, flush=True)
    began_run = time.time()
    if old:
        disk, kernel = build_old()
        disk = lab.copy_disk(disk, lab.WORK / 'flood-old.img')
        kernel_map = kernel.with_name(kernel.name + '.map')
    else:
        disk = lab.copy_disk(lab.BUILD / 'disk.img', lab.WORK / 'flood-new.img')
        kernel_map = lab.BUILD / 'kernel_linked.mbin.map'
    ticks_at = lab.symbol(kernel_map, 'g_irq_count')
    # the scheduler's idle time, in clock units (256 a tick): it grows only while the CPU waits in WFI
    idle_at = lab.symbol(kernel_map, 'g_idle_time')
    port, peer = lab.e2e.free_ports(2)
    a = lab.boot('A', disk, port, peer, lab.A_MAC)
    machines = {'A': a}
    out = {'kernel': 'old' if old else 'built', 'calm_s': calm, 'flood_s': flood, 'every_s': SAMPLE_S, 'samples': [], 'during': None}
    try:
        a.focus_terminal()
        t0 = time.time()

        def sample(phase: str) -> None:
            # a 1 ms machine.run (what the run thread asks for anyway) answers the instructions retired so far
            ran, _, _ = lab.request(a, 'machine.run', {'ms': 1})
            value = lab.read_word(a, ticks_at)
            idle = lab.read_word(a, idle_at)
            out['samples'].append([round(time.time() - t0, 3), value, phase, ran['instructions'], idle])

        while time.time() - t0 < calm:
            sample('calm')
            time.sleep(SAMPLE_S)
        start = time.time()
        proc = subprocess.Popen([sys.executable, '-c', FLOODER, str(peer), str(port), str(flood)],
                                stdout=subprocess.PIPE, text=True)
        typed = False
        while proc.poll() is None:
            sample('flood')
            if not old and not typed and time.time() - start > 1.5:
                typed = True
                began = time.time()
                run_ = lab.command(a, 'ip', timeout=flood + 30)
                out['during'] = {'line': 'ip', 'output': run_.output, 'code': run_.code, 'seconds': round(time.time() - began, 2),
                                 'ended_in_flood': proc.poll() is None}
            time.sleep(SAMPLE_S)
        out['frames_sent'] = int(proc.communicate()[0].strip() or 0)
        out['flood_wall_s'] = round(time.time() - start, 3)
        stop = time.time()
        while time.time() - stop < after:
            sample('after')
            time.sleep(SAMPLE_S)
        ip_s = lab.command(a, 'ip -s')
        out['ip_s'] = {'output': ip_s.output, 'code': ip_s.code}
    finally:
        logs = lab.close(machines, [disk])
    out['report'] = lab.e2e.REPORT.search(logs['A']).groupdict() if lab.e2e.REPORT.search(logs['A']) else None
    out.update(rates_of(out['samples']))
    out['seconds'] = round(time.time() - began_run)
    say(json.dumps({k: out[k] for k in ('kernel', 'frames_sent', 'flood_wall_s', 'ticks_per_s', 'speed_m', 'instrs_per_tick', 'idle_share')},
                   ensure_ascii=False))
    for t, v, phase, instrs, idle in out['samples']:
        say(f'  {t:7.2f} s  {phase:5}  ticks {v}  instructions {instrs:,}  idle {idle:,}')
    if out['during']:
        say(f"  `ip` during the flood: {out['during']['seconds']} s, exit {out['during']['code']}")
    say(out['ip_s']['output'])
    say(out['report'])
    out['printed'] = printed
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0], formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--old', action='store_true', help='drain_hw as it was before the fix (built under build/tmp/learn-network/old)')
    ap.add_argument('--seconds', type=float, default=8.0, help='how long the flood lasts')
    args = ap.parse_args()
    run(old=args.old, flood=args.seconds)


if __name__ == '__main__':
    main()
