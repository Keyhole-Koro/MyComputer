# MyComputer

A computer built from scratch: an instruction set and its emulator, a kernel
with isolated user processes, a windowed desktop OS that talks IPv4 to a second
machine over a virtual network card, and MyLang with its own compiler,
assembler, linker, standard library and language server.

![The MyOS desktop: the Editor with a shopping list, a terminal that has just
run a user-space program, and Task Manager graphing CPU use and listing each
process's threads, CPU and memory](docs/images/desktop.png)

Desktop apps are MyLang code. The Terminal window above is this `@app`: its
fields hold its state, `view` says what the state looks like, and `open` starts
the shell on the screen once the window is up. The framework keeps the window
in step with the state.

<!-- snippet: system/MyOS/src/apps/terminal.dom.mln start="/**" end="}" -->
```rust
// system/MyOS/src/apps/terminal.dom.mln
/**
 * The state of a terminal.
 * @property screen What the shell runs on.
 * @property shell The shell, while it runs.
 */
@app
@icon("terminal")
struct Terminal {
    Screen screen;
    Option<Pid> shell;
};

impl App for Terminal {
    Self start() { return Terminal { screen: ui.screen() }; }

    View (Self t) view() {
        return <Window title="Terminal" w={600} h={400}>
            <Terminal screen={t.screen} w={600} h={368} focus={true} anchor={ui.GROW_W | ui.GROW_H} testId="terminal" />
        </Window>;
    }

    /** The shell starts on the launch, the first open. */
    void (borrow Self t) open(str path) {
        if (t.shell.is_some()) { return; }
        case terminal.spawn_bound("sh", t.screen) of {
            Ok(pid) -> ({ t.shell = Some(pid); });
            Err(e) -> ({
                t.screen.write("sh: ");
                t.screen.write(e.describe());
                t.screen.write("\n");
            });
        };
    }
}
```
<!-- /snippet -->

The code block and screenshot are regenerated with `make readme` (after
`make build`); `make qa` fails if the code block drifts from its source.

## Build And Run

Build the full system (MyFirmware + MyKernel/MyOS) and run it in the emulator:

```bash
make run
```

Build the system without opening a display window:

```bash
make run ARGS="--headless --step 300000"
```

Build the system images without running them:

```bash
make build
```

Both rebuild only what changed. Each source's objects keep a stamp of the
tools, the options and every source the compile read, and a source whose stamp
still matches is not compiled again; the rest compile one job per CPU
(`MYBUILD_JOBS=n` to change it), each job through one `mlc --serve` that keeps
the modules it has loaded for its next source. The build uses the toolchain as
it is built: after changing the compiler or the assembler, rebuild it (for
example `make -C toolchain/MyLangCompiler mlc`) and the next build compiles
everything again. `MYBUILD_MLC_SERVER=0` runs an mlc per source instead.

Run two machines wired together by MyNet, the emulator's virtual network card:
windows A (10.0.0.1) and B (10.0.0.2), each on a fresh copy of the disk, with
what each card sends and receives captured in `build/net/` (see
[Network](#network); `ARGS="--headless --seconds N"` runs them without windows
for N seconds):

```bash
make run-net
```

Boot headless and save the desktop as a PNG (`OUT=path` to change the name):

```bash
make screenshot
```

(Note: `make kernel` can still be used for testing the kernel directly in ROM)

Build the emulator:

```bash
make -C runtime/MyEmulator
```

Run the emulator directly:

```bash
runtime/MyEmulator/target/release/myemu -i system/MyKernel/build/main_linked.mbin
```

## Tests

Full QA runner:

```bash
make qa
```

Compiler integration tests:

```bash
make mlc-test
```

MyLang syntax, token, and semantic-token tests are included in the compiler
test suite. The shared syntax engine builds an LR(1) table from the grammar;
the compiler and the LSP use the same syntax-checking path for diagnostics.

Assembler / linker:

```bash
make as-test
make linker-test
```

MyKernel subsystem tests:

```bash
./toolchain/MyLangTester/build/mytest system/MyKernel/tests/heap
./toolchain/MyLangTester/build/mytest system/MyKernel/tests/scheduler
./toolchain/MyLangTester/build/mytest system/MyOS/tests/fs
```

UI: graphics primitives against the emulator's 2D accelerator, input queues,
DOM hit-dispatch, and the headless end-to-end desktop test through the strict
MyOS automation API:

```bash
make qa-graphics
make qa-dom
make dom-tester-test
make apps-test
make dom-inspect ARGS="--watch"
```

Network: the protocol, stack and driver unit tests are the `net` suite of
`make qa`. The end-to-end test boots two machines that ping each other and
trade datagrams, then stands in for a Linux host as one machine's peer (exact
replies, broken frames, a burst and a flood), and boots one machine with no
network:

```bash
make net-test
```

## Desktop UI

`system/MyOS/src/ui/` is a small window system on top of the emulator's 2D
accelerator: anti-aliased proportional text (`font_sans.mln`, generated from a
system TTF by `make font` / `tools/gen_font.py`), rounded windows with a soft
shadow, a title bar (close / minimize / maximize) with drag-to-move and a
resize grip, focus and z-order, right-click window and desktop menus, buttons,
checkboxes, single- and multi-line text fields, lists, a taskbar with an app
launcher and an uptime clock, and Tab focus movement. Apps describe their
windows in `.dom.mln` markup (see `src/apps/`); colours and metrics live in
`theme.mln`. Details: [`system/MyOS/docs/DOM_SPEC.md`](system/MyOS/docs/DOM_SPEC.md),
[`runtime/MyEmulator/readme.md`](runtime/MyEmulator/readme.md).

## User-space programs

The kernel runs isolated user processes (own page tables, W^X, syscalls) — see
[`docs/design/user-space-processes-and-syscalls.md`](docs/design/user-space-processes-and-syscalls.md).
Programs live in `system/MyOS/user/apps/*.mln` (`namespace app;` exporting
`i32 main()`); `make build` compiles each into an MBIN v2 executable, and
`tools/mkfs.py` places them on the disk image alongside a couple of text
files. The desktop's **Terminal** runs one of them, the shell `sh`: type a
program's name and what it takes, such as `echo hello` or `cat readme.txt`
(it reads them with `process.args()`), or `ls`, and `help` for the rest. Up and
Down bring back earlier lines, Left and Right move in the line, and Ctrl+C ends
the program running. You can also browse the disk with **Files** and edit with
**Editor**, all reachable from the taskbar's MyOS menu; text fields share one
clipboard (Ctrl+X, C, V, A, and Ctrl+Shift+C, V in the terminal). A process's
stdout is routed to its terminal, and a line typed there to the process started
last, through the kernel's console hooks (`system/MyOS/src/proc/console.mln`).
Three programs use the network: `ip` shows the interface and what it counted
(`ip -s` for more), `ping 10.0.0.2` sends ICMP echo requests, and `udp listen 7`
on one machine with `udp send 10.0.0.2 7 hello` on the other trade a datagram.

## Network

Two MyComputer machines on one host talk over MyNet, a point-to-point Ethernet
card the emulator carries as one host UDP datagram per frame
(`runtime/MyEmulator/src/machine/net.rs`). The card has four registers, and a
received frame raises IRQ cause bit 10; the kernel's driver
(`system/MyKernel/src/io/net.unsafe.mln`) moves frames from the interrupt into
a ring of 16, leaving them in the card while the ring is full. MyOS's stack
(`system/MyOS/src/net/`) calls the machine 10.0.0.N/24, N being its MAC
address's last byte, answers ARP and ping in a thread of its own, and offers
ICMP echo and UDP to programs through the `NET_*` OS_CALL services and
MyStdLib's `hosted/net`. There is no TCP, router, DHCP or IPv6. The design is
[`docs/design/mynet-virtual-nic.md`](docs/design/mynet-virtual-nic.md); one
frame's way through the layers is
[`docs/learn/mynet-network-path.md`](docs/learn/mynet-network-path.md).

## Debugging

`qa/runners/run_kernel.py` creates a session directory under `system/MyKernel/build/sessions/`
by default. It stores build logs, emulator logs, serial output, register dumps, memory
dumps, and related debug artifacts there.

Common options:

```bash
make kernel ARGS="--trace --step 10000"
make kernel ARGS="--headless --profile profile.json --step 300000"
make kernel ARGS="--mem 0x00000000 0x100"
```

Profile report:

```bash
make profile ARGS="system/MyKernel/build/sessions/<session>/profile.json"
```

## MyLang And VS Code

For syntax diagnostics and semantic highlighting in VS Code, install the
extension in [`tools/vscode-mylang`](tools/vscode-mylang/README.md). The
extension launches the repository's MyLang LSP and supports `.mln` and `.mlx`
files. The LR(1) engine that parses for both the compiler's syntax checker and
the server is [`toolchain/MySyntaxEngine`](toolchain/MySyntaxEngine/README.md),
and the server's design is
[`docs/design/mylang-lsp-architecture.md`](docs/design/mylang-lsp-architecture.md).

## Directory Structure

```text
.
├── architecture/             # Architecture notes and design docs
├── contracts/                # Data-only semantic and wire contracts
├── docs/                     # Project-wide documentation
├── hardware/
│   └── verilator/            # Verilog/Verilator hardware model
├── issues/                   # Proposed / completed work tickets
├── qa/                       # Test scripts, build runners, debug helpers
├── runtime/
│   └── MyEmulator/           # Emulator implementation
├── system/
│   ├── MyFirmware/           # Boot firmware (ROM)
│   ├── MyKernel/             # Core OS kernel
│   ├── MyAppFramework/       # App SDK and process runtime
│   └── MyOS/                 # OS services, file system, UI, and apps
├── toolchain/
│   ├── MyAssembler/          # Assembler
│   ├── MyLangCompiler/       # Compiler (incl. native .dom.mln UI syntax)
│   ├── MySyntaxEngine/       # Generic LR(1) syntax engine
│   ├── MyLinker/             # Linker
│   ├── MyStdLib/             # MyLang standard library
│   ├── MyLangTester/         # MyLang test tooling
│   └── MyLangTestKit/        # MyLang mock/spy test-double runtime
├── tools/                    # Helper tools and editor integration
│   ├── vscode-mylang/        # VS Code syntax/LSP integration
│   └── MyLangServerProtocol/ # MyLang LSP server
├── .devcontainer/            # Dev container settings
└── readme.md                 # This file
```
