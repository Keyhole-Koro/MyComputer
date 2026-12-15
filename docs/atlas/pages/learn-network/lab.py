"""第 13 章の実験台: what record.py, try_ping.py and flood.py share.

A machine here is MyOS booted under `myemu --control-stdio` on its own copy of a disk image, its MyNet card on a
127.0.0.1 port that nothing else holds. The guest runs only while a control request is served, so a thread per
machine asks for machine.run over and over (the network E2E test's Machine, system/MyOS/tests/net_e2e_test.py, is
used as it is); every request of ours goes through that machine's gate. Everything made here goes under
build/tmp/learn-network/; the build's own images and disk are only read.
"""
from __future__ import annotations

import shutil
import struct
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
WORK = ROOT / 'build' / 'tmp' / 'learn-network'
BUILD = ROOT / 'build'
MYEMU = ROOT / 'runtime' / 'MyEmulator' / 'target' / 'release' / 'myemu'
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
sys.dont_write_bytecode = True
import net_e2e_test as e2e  # noqa: E402
from mydomtester import MyOS  # noqa: E402

A_MAC, B_MAC = '02:00:00:00:00:01', '02:00:00:00:00:02'


def copy_disk(source: Path, target: Path) -> Path:
    """A copy of a 1 GiB disk image that stays sparse."""
    target.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['cp', '--sparse=always', '--reflink=auto', str(source), str(target)], check=True)
    return target


def boot(name: str, disk: Path, port: int, peer: int, mac: str, *, pcap: Path | None = None,
         firmware: Path = BUILD / 'firmware_linked.mbin', extra: list[str] | None = None) -> e2e.Machine:
    """MyOS on `disk`, its card taking frames on 127.0.0.1:port and sending them to 127.0.0.1:peer; 1 ms ticks
    (--timer-interval 1000), as `make run-net` has them."""
    args = ['--disk', str(disk), '--timer-interval', '1000', '--net-udp-bind', f'127.0.0.1:{port}',
            '--net-udp-peer', f'127.0.0.1:{peer}', '--net-mac', mac]
    if pcap is not None:
        args += ['--net-pcap', str(pcap)]
    return e2e.Machine(name, MyOS.launch(firmware, myemu_path=MYEMU, extra_args=args + list(extra or [])))


def request(machine: e2e.Machine, method: str, params: dict, **options):
    """A control request through the machine's gate: (its answer, the wall time before it went, after it came)."""
    machine._enter(True)
    try:
        before = time.time()
        answer = machine._raw(method, params, **options)
        return answer, before, time.time()
    finally:
        machine._leave()


def read_word(machine: e2e.Machine, address: int) -> int:
    """A word of the guest's physical memory, unsigned (reading runs nothing)."""
    answer, _, _ = request(machine, 'memory.read', {'address': address, 'length': 4})
    return int(answer['hex'], 16)


def symbol(map_path: Path, name: str, module: str = '') -> int:
    """The address of a kernel symbol, a private one (`name-[module:n]`) included, from a linker map; `module`
    says which file's when several have one of that name."""
    tag = f'{name}-[{module}:' if module else f'{name}-['
    hits = [int(address, 16) for address, _, sym in (line.partition(' ') for line in map_path.read_text().splitlines())
            if address.startswith('0x') and ((sym == name and not module) or sym.startswith(tag))]
    if len(hits) != 1:
        raise SystemExit(f'{map_path.name}: {name} is at {len(hits)} places')
    return hits[0]


def read_bytes(machine: e2e.Machine, address: int, length: int) -> bytes:
    """Bytes of the guest's physical memory (reading runs nothing)."""
    answer, _, _ = request(machine, 'memory.read', {'address': address, 'length': length})
    return bytes.fromhex(answer['hex'])


def pcap_records(path: Path) -> list[tuple[float, bytes]]:
    """The frames of a classic pcap capture and the host's wall time of each; a record still being written is left out."""
    data = path.read_bytes() if path.exists() else b''
    out, at = [], 24
    while at + 16 <= len(data):
        seconds, micros, kept, _ = struct.unpack_from('<IIII', data, at)
        if at + 16 + kept > len(data):
            break
        out.append((seconds + micros / 1e6, data[at + 16:at + 16 + kept]))
        at += 16 + kept
    return out


def tcpdump(path: Path, *flags: str) -> list[str]:
    """What `tcpdump -r <capture> <flags>` prints, or None when tcpdump is not installed."""
    if not shutil.which('tcpdump'):
        return None
    done = subprocess.run(['tcpdump', '-r', str(path), *flags], capture_output=True, text=True)
    return done.stdout.splitlines()


def command(machine: e2e.Machine, line: str, timeout: float = e2e.COMMAND_TIMEOUT_S) -> e2e.Run:
    """Types a command at the machine's shell and waits for it to end: what it printed and its exit code."""
    return machine.finish(machine.start(line), line, timeout)


def close(machines: dict, disks: list[Path]) -> dict:
    """Ends every machine by closing its stdin, so each prints its card's report; deletes the disks. Returns each
    machine's log (what the emulator wrote to stderr)."""
    logs = {}
    try:
        for name, machine in machines.items():
            try:
                logs[name] = machine.close()
            except Exception as error:  # a machine that died has nothing more to say
                logs[name] = f'(closing failed: {error})'
    finally:
        for disk in disks:
            Path(disk).unlink(missing_ok=True)
    return logs
