#!/usr/bin/env python3
"""Run two MyComputer machines wired together by MyNet: `make run-net`.

A has the MAC address 02:00:00:00:00:01, so MyOS calls it 10.0.0.1; its card
takes frames on 127.0.0.1:9001 and sends them to 127.0.0.1:9002. B is
02:00:00:00:00:02, 10.0.0.2, the other way round. Their windows are titled
"MyComputer A 10.0.0.1" and "MyComputer B 10.0.0.2". In their Terminals, try
`ip`, `ping 10.0.0.2` on A, or `udp listen 7` on B and then
`udp send 10.0.0.2 7 hello` on A.

Each machine boots its own copy of build/disk.img, made afresh on every run
(build/net/a.img and b.img), so what one writes to its disk the other does not
see, and the next run starts clean. Each card writes what it sends and takes
to build/net/a.pcap and b.pcap (`tcpdump -r build/net/a.pcap`). What each
machine prints is shown here, each line marked [A] or [B], and kept in
build/net/a.log and b.log. The run ends when both machines have, or when one
fails (a port another program holds); Ctrl+C ends both, and each prints its
card's report. One pair runs at a time: a second run stops at once, before it
touches the first pair's disks, captures or logs.

It runs what `make build` made; `make run-net` builds first.
"""

import argparse
import fcntl
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from qa.runners.runner_common import GREEN, MYEMU, RED, YELLOW, status_line
from tools.project_paths import REPO_ROOT

BUILD_DIR = REPO_ROOT / "build"
NET_DIR = BUILD_DIR / "net"
FIRMWARE = BUILD_DIR / "firmware_linked.mbin"
DISK = BUILD_DIR / "disk.img"
# Held while a pair runs (see main).
LOCK = NET_DIR / "run-net.lock"

# name, MAC address, port taken, port sent to
MACHINES = (
    ("A", "02:00:00:00:00:01", 9001, 9002),
    ("B", "02:00:00:00:00:02", 9002, 9001),
)


class Machine:
    """One emulator, its files under build/net and the thread that shows its output."""

    def __init__(self, name: str, mac: str, port: int, peer_port: int, headless: bool):
        stem = name.lower()
        self.name = name
        self.address = f"10.0.0.{int(mac.split(':')[-1], 16)}"
        self.disk = NET_DIR / f"{stem}.img"
        self.pcap = NET_DIR / f"{stem}.pcap"
        self.log = NET_DIR / f"{stem}.log"
        # cp keeps the 1 GiB image sparse (and shares its blocks where it can).
        subprocess.run(["cp", "--sparse=always", "--reflink=auto", str(DISK), str(self.disk)], check=True)
        # --timer-interval 1000: 1 ms ticks, as `make run` has them; ping's
        # times assume them.
        self.command = [
            str(MYEMU), "-i", str(FIRMWARE), "--disk", str(self.disk), "--timer-interval", "1000",
            "--net-udp-bind", f"127.0.0.1:{port}", "--net-udp-peer", f"127.0.0.1:{peer_port}",
            "--net-mac", mac, "--net-pcap", str(self.pcap),
            "--title", f"MyComputer {name} {self.address}",
            "-o", str(NET_DIR / f"{stem}.registers.txt"),
        ]
        if headless:
            self.command.append("--headless")
        self.proc: subprocess.Popen | None = None
        self._echo: threading.Thread | None = None

    def start(self) -> None:
        self.proc = subprocess.Popen(self.command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                     text=True, errors="replace", bufsize=1)
        self._echo = threading.Thread(target=self._show_output, name=f"output {self.name}", daemon=True)
        self._echo.start()

    def _show_output(self) -> None:
        assert self.proc is not None and self.proc.stdout is not None
        with self.log.open("w", encoding="utf-8") as log:
            for line in self.proc.stdout:
                log.write(line)
                log.flush()
                print(f"[{self.name}] {line}", end="", flush=True)

    def running(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def failed(self) -> bool:
        """Whether it has ended with an error, such as a port another program holds."""
        return self.proc is not None and self.proc.poll() not in (None, 0)

    def end(self) -> None:
        """Asks the emulator to stop; it then prints its report and exits."""
        if self.running():
            self.proc.send_signal(signal.SIGTERM)

    def wait(self) -> int:
        assert self.proc is not None and self._echo is not None
        code = self.proc.wait()
        self._echo.join(timeout=10)
        return code


def main() -> int:
    parser = argparse.ArgumentParser(description="Run two MyComputer machines wired together by MyNet.")
    parser.add_argument("--headless", action="store_true", help="run without windows")
    parser.add_argument("--seconds", type=float, metavar="N",
                        help="end both machines after N seconds (as Ctrl+C would)")
    args = parser.parse_args()

    for path in (MYEMU, FIRMWARE, DISK):
        if not path.exists():
            status_line("FAIL", f"{path.relative_to(REPO_ROOT)} is missing: run make build (make run-net does)", RED)
            return 1
    NET_DIR.mkdir(parents=True, exist_ok=True)
    # A second run would copy over the disks the running pair has open and
    # truncate its logs before its own emulators failed on the ports, so it
    # stops here. The lock is this process's until it exits.
    lock = LOCK.open("a")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        status_line("FAIL", "another make run-net is running", RED)
        return 1
    machines = [Machine(name, mac, port, peer, args.headless) for name, mac, port, peer in MACHINES]
    for machine in machines:
        status_line("INFO", f"{machine.name}: {machine.address}, {machine.disk.relative_to(REPO_ROOT)}, "
                            f"capture {machine.pcap.relative_to(REPO_ROOT)}, log {machine.log.relative_to(REPO_ROOT)}",
                    YELLOW)
    for machine in machines:
        machine.start()

    # Ctrl+C reaches both emulators too (they are in this process group); a
    # SIGTERM to this script, or --seconds, is passed on to them.
    signal.signal(signal.SIGTERM, lambda *_: [machine.end() for machine in machines])
    try:
        deadline = time.monotonic() + args.seconds if args.seconds else None
        while any(machine.running() for machine in machines):
            # A machine alone on the link has nobody to talk to: one that
            # could not start (its port taken, say) ends the other.
            if (deadline is not None and time.monotonic() >= deadline) or any(m.failed() for m in machines):
                for machine in machines:
                    machine.end()
                deadline = None
            time.sleep(0.2)
    except KeyboardInterrupt:
        for machine in machines:
            machine.end()
    codes = []
    for machine in machines:
        while True:
            try:
                codes.append(machine.wait())
                break
            except KeyboardInterrupt:
                machine.end()
    if any(codes):
        # A negative code is the signal that ended an emulator still starting.
        status_line("FAIL", ", ".join(f"{m.name} exited with {code}" if code >= 0 else f"{m.name} was ended"
                                      for m, code in zip(machines, codes)), RED)
        return 1
    status_line("DONE", "both machines ended; captures in build/net/a.pcap and build/net/b.pcap", GREEN)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
