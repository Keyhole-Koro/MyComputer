"""Records what the chapter 「CPU」 shows: the code it reads and the run it follows.

The run is the machine's first instructions after power-on. myemu puts the firmware (build/firmware_linked.mbin) at
address 0 and starts there; within 57 instructions the firmware writes its first character, f, to the serial port.
The emulator prints each instruction it runs (--trace) and the registers once it has run N of them (--step N), and
the run is the same every time (interrupts are off and the SSD finishes at the next device poll, which comes every
1000 instructions), so `--step 0`, `--step 1`, … give the registers and the stack after each instruction. The
recorder also follows the first print_str to its return, the division the firmware does on line 70, the jump to the
kernel and the kernel's first LUI, 24,880 instructions in.

Before it runs anything it checks that build/firmware_linked.mbin is what the pinned firmware makes: it builds the
firmware again from the pinned sources into build/course-sandbox/learn-cpu/ (qa/runners/build_toolchain.py, the
build's own tool) and compares the bytes. The emulator runs on a copy of build/disk.img in the same directory, which
is removed afterwards. The code is cut from the commits the root pins (_course/excerpts.py); the compiler's
assembly comes from the check's build, which is the pinned source's.

    python3 docs/atlas/pages/learn-cpu/record.py        # about 1 s (the first time, the firmware check builds: a few s)
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / 'data'
sys.path.insert(0, str(HERE.parent / '_course'))
from excerpts import ROOT, cut, piece, pins, show, sources  # noqa: E402

EMU = ROOT / 'runtime' / 'MyEmulator' / 'target' / 'release' / 'myemu'
FW = ROOT / 'build' / 'firmware_linked.mbin'
SANDBOX = ROOT / 'build' / 'course-sandbox' / 'learn-cpu'
FW_SOURCES = ['system/MyFirmware/src/boot/stub.masm', 'system/MyFirmware/src/fw/main.unsafe.mln', 'system/MyFirmware/src/fw/jump.masm']
MASM = 'system/MyFirmware/src/fw/main.unsafe.masm'   # where the build writes the compiler's assembly (under build/)
STACK_LO, STACK_LEN = 0x1FFFFFD4, 44                 # the first two frames' ten words, and the word under them

# id: (repository, file, [pieces], language); the pieces are _course/excerpts.py's.
EXCERPTS = {
    'emu.load': ('runtime/MyEmulator', 'src/app.rs', [
        ('lines', 'const LOAD_ADDRESS', 'const LOAD_ADDRESS'),
        ('lines', 'machine.load_program(&binary, LOAD_ADDRESS);', 'machine.set_instruction_pointer(LOAD_ADDRESS);')], 'rust'),
    'emu.cpu': ('runtime/MyEmulator', 'src/machine/cpu.rs', [
        ('lines', 'pub(super) struct Cpu {', 'pub interrupt_enable: bool,'),
        ('lines', 'pub fn new() -> Self {', 'link_register: 0,')], 'rust'),
    'emu.ram': ('runtime/MyEmulator', 'src/constants.rs', [('lines', 'pub const RAM_START', 'pub const RAM_END_EXCLUSIVE')], 'rust'),
    'emu.regs': ('runtime/MyEmulator', 'src/machine/registers.rs', [('fn', 'pub(super) fn get_register(&self, reg: u8)')], 'rust'),
    'emu.opcodes': ('runtime/MyEmulator', 'src/instruction.rs', [('lines', 'opcodes! {', 'Halt = 0x3F', 1)], 'rust'),
    'emu.decode': ('runtime/MyEmulator', 'src/instruction.rs', [
        ('fn', 'pub fn decode_instruction(machine_code: u32) -> DecodedInstruction {'),
        ('fn', 'pub fn sign_extend_21(x: u32) -> i32 {')], 'rust'),
    'emu.step': ('runtime/MyEmulator', 'src/machine/run_loop.rs', [
        ('lines', 'pub(super) fn step(&mut self, options: DebugOptions)', 'let inst = decode_instruction(instruction);'),
        ('lines', 'self.cpu.program_counter = pc.wrapping_add(4);', 'self.cpu.instrs_retired = self.cpu.instrs_retired.wrapping_add(1);')], 'rust'),
    'emu.fetch': ('runtime/MyEmulator', 'src/machine/memory_bus.rs', [('fn', 'pub(super) fn fetch_instruction(&mut self)')], 'rust'),
    'emu.call': ('runtime/MyEmulator', 'src/machine/cpu_exec.rs', [('lines', 'Opcode::Call => {', 'Opcode::Jmp => {', -1)], 'rust'),
    'emu.pushpop': ('runtime/MyEmulator', 'src/machine/cpu_exec.rs', [('lines', 'Opcode::Push => {', 'Opcode::In => {', -1)], 'rust'),
    'emu.push': ('runtime/MyEmulator', 'src/machine/stack.rs', [('fn', 'pub(super) fn push(&mut self, value: u32)')], 'rust'),
    'emu.mov': ('runtime/MyEmulator', 'src/machine/cpu_exec.rs', [('lines', 'Opcode::Mov => {', 'Opcode::Movi => {', -1)], 'rust'),
    'emu.addis': ('runtime/MyEmulator', 'src/machine/cpu_exec.rs', [('lines', 'Opcode::Addis => {', 'Opcode::Sub => {', -1)], 'rust'),
    'emu.lui': ('runtime/MyEmulator', 'src/machine/cpu_exec.rs', [('lines', 'Opcode::Lui => {', 'Opcode::Ld => {', -1)], 'rust'),
    'emu.ldst': ('runtime/MyEmulator', 'src/machine/cpu_exec.rs', [('lines', 'Opcode::Ld => {', 'Opcode::Swp => {', -1)], 'rust'),
    'emu.cmp': ('runtime/MyEmulator', 'src/machine/cpu_exec.rs', [('lines', 'Opcode::Cmp => {', 'Opcode::And => {', -1)], 'rust'),
    'emu.jumps': ('runtime/MyEmulator', 'src/machine/cpu_exec.rs', [
        ('lines', 'Opcode::Jmp => {', 'Opcode::Jz => {', -1),
        ('lines', 'Opcode::Jl => {', 'Opcode::Ja => {', -1)], 'rust'),
    'emu.zero': ('runtime/MyEmulator', 'src/machine/registers.rs', [('fn', 'pub(super) fn update_zero_flag(&mut self, value: u32)')], 'rust'),
    'emu.sr': ('runtime/MyEmulator', 'src/constants.rs', [('lines', 'pub const SR_IE', 'pub const SR_USER')], 'rust'),
    'emu.serial': ('runtime/MyEmulator', 'src/machine/memory_bus.rs', [('lines', 'SERIAL_TX_ADDR => {', 'self.serial_tx(')], 'rust'),
    'asm.regs': ('toolchain/MyAssembler', 'src/instructions.c', [('lines', 'const char *const register_names[] = {', '};')], 'c'),
    'asm.encode': ('toolchain/MyAssembler', 'src/codeGen.c', [
        ('fn', 'uint32_t encodeRegReg(InstrRegReg instr) {'),
        ('lines', 'return ENCODE(instr.opcode, 26) | ENCODE(instr.reg1, 21) | ENCODE(instr.imm21', 'return ENCODE(instr.opcode, 26) | ENCODE(instr.reg1, 21) | ENCODE(instr.imm21')], 'c'),
    'asm.movi': ('toolchain/MyAssembler', 'src/parser.c', [('lines', '// reg, label: load the label', 'return upper;')], 'c'),
    'ld.patch': ('toolchain/MyLinker', 'src/Linker.cpp', [('lines', 'case RELOC_HI21:', 'return (existing & 0xFFE00000u) | (target & 0x000007FFu);')], 'c'),
    'mlc.r0': ('toolchain/MyLangCompiler', 'src/backend/codegen/codegen_call.c', [('lines', 'r0 must stay 0', 'relying on r0 being zero')], 'c'),
    'mlc.prologue': ('toolchain/MyLangCompiler', 'src/backend/codegen/codegen_func.c', [('lines', '; prologue', 'addis sp, -%d')], 'c'),
    'fw.stub': ('system/MyFirmware', 'src/boot/stub.masm', [('label', '__START__')], 'masm'),
    'fw.main': ('system/MyFirmware', 'src/fw/main.unsafe.mln', [('lines', 'export void fw_main() {', 'print_str("firmware: loading OS')], 'mln'),
    'fw.print_str': ('system/MyFirmware', 'src/fw/main.unsafe.mln', [('fn', 'void print_str(str s) {')], 'mln'),
    'fw.serial': ('system/MyFirmware', 'src/fw/main.unsafe.mln', [('lines', 'i32 SERIAL_TX_ADDR = 0x24000000;', 'i32 SERIAL_TX_ADDR = 0x24000000;')], 'mln'),
    'fw.div': ('system/MyFirmware', 'src/fw/main.unsafe.mln', [('lines', 'i32* image_end = (i32*)(KERNEL_BASE + 4);', 'i32 blocks = (*image_end')], 'mln'),
    'fw.jump': ('system/MyFirmware', 'src/fw/jump.masm', [('label', 'jump_to_kernel')], 'masm'),
    'os.banner': ('system/MyOS', 'src/boot/main.unsafe.mln', [('fn', 'void kernel_boot_banner() {')], 'mln'),
    'v.regs': ('hardware/verilator', 'cpu.v', [('lines', '// Register Mapping', 'reg [31:0] r [0:12];')], 'v'),
    'v.decode': ('hardware/verilator', 'cpu.v', [('lines', 'wire [31:0] ir = mem_rdata;', 'wire [31:0] imm21_sext')], 'v'),
    'v.cycle': ('hardware/verilator', 'cpu.v', [
        ('lines', 'FETCH: begin', 'case (opcode)'),
        ('lines', "6'h1B: begin // CALL", "6'h14: begin // PUSH r1", -1)], 'v'),
    'v.push': ('hardware/verilator', 'cpu.v', [
        ('lines', "6'h14: begin // PUSH r1", "6'h15: begin // POP r1", -1),
        ('lines', 'MEM_WRITE_WAIT: begin', 'ATOMIC_READ_WAIT: begin', -2)], 'v'),
}
# the compiler's assembly for the firmware: cut from the check's build (the pinned source's), not from a commit
MASM_EXCERPTS = {
    'masm.main': [('lines', 'main_fw_main:', 'call print_str')],
    'masm.enter': [('lines', 'print_str:', 'store r3, r5')],
    'masm.cond': [('lines', 'b_L_while_cond_1:', 'jmp b_L_while_end_1')],
    'masm.tx': [('lines', 'b_L_while_body_1:', 'store r3, r1')],
    'masm.byte': [('lines', '  .loc 11', 'storeb r3, r1')],
    'masm.next': [('lines', '  .loc 12', 'mov  pc, lr')],
    'masm.div': [('lines', 'b_div_grow_9:', 'b_div_sign_9:', -1)],
}

TRACE = re.compile(r'PC: 0x([0-9A-F]{8}), Instruction: 0x([0-9A-F]{8}), (\w+) r1=0x([0-9A-F]+) r2=0x([0-9A-F]+) imm=0x([0-9A-F]+)\n')
REG = re.compile(r'^(R[0-7]|SP|BP|PC|SR|LR): 0x([0-9A-F]{8})$', re.M)
FLAGS = re.compile(r'FLAGS: C=(\w+) Z=(\w+) S=(\w+) O=(\w+)')
MEM = re.compile(r'^0x([0-9A-F]{8}):((?: [0-9A-F]{2})+)$', re.M)
ASM_NAME = {'load': 'LD', 'store': 'ST', 'loadb': 'LDB', 'storeb': 'STB'}
REGISTERS = ('r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'pc', 'sp', 'bp', 'sr', 'lr')


def check_firmware(repos):
    """Builds the pinned firmware into the sandbox and compares it with the build's: they must be the same bytes."""
    sha = repos['system/MyFirmware'][0]
    if subprocess.run(['git', '-C', str(ROOT / 'system/MyFirmware'), 'diff', '--quiet', sha, '--', 'src'], check=False).returncode:
        sys.exit('system/MyFirmware/src differs from the commit the root pins: the check would not build the pinned firmware')
    build = SANDBOX / 'fw'
    out = build / 'firmware_linked.mbin'
    subprocess.run([sys.executable, str(ROOT / 'qa/runners/build_toolchain.py'), *FW_SOURCES, '-o', str(out), '--build-dir', str(build)],
                   cwd=ROOT, check=True, capture_output=True, text=True)
    if out.read_bytes() != FW.read_bytes():
        sys.exit(f'{FW} is not what the pinned firmware makes (make build, then record again)')
    return (build / MASM).read_text(encoding='utf-8'), (ROOT / 'build' / 'firmware_linked.mbin.lines').read_text(encoding='utf-8')


def emu(disk, *args):
    t = time.monotonic()
    out = subprocess.run([str(EMU), '-i', str(FW), '--disk', str(disk), '--headless', *args], cwd=ROOT, check=True,
                         capture_output=True, text=True, errors='replace', timeout=300).stdout
    return out, time.monotonic() - t


def trace_of(out):
    """Each instruction the trace printed, and what the serial port wrote while it ran."""
    ins, said, at = [], {}, 0
    for m in TRACE.finditer(out):
        gap = out[at:m.start()]
        if ins and gap:
            said[len(ins)] = gap   # printed by the instruction before this line
        pc, word, name, r1, r2, imm = m.groups()
        ins.append({'n': len(ins) + 1, 'pc': int(pc, 16), 'w': int(word, 16), 'op': name, 'r1': int(r1, 16), 'r2': int(r2, 16), 'imm': int(imm, 16)})
        at = m.end()
    tail = out[at:out.find('[STEP]', at)]
    if ins and tail:
        said[len(ins)] = tail
    return ins, said


def state_of(out):
    regs = {k: int(v, 16) for k, v in REG.findall(out)}
    f = FLAGS.search(out)
    mem = b''.join(bytes.fromhex(m.group(2).replace(' ', '')) for m in MEM.finditer(out))
    words = [int.from_bytes(mem[i:i + 4], 'big') for i in range(0, len(mem), 4)]
    return {'r': [regs[f'R{i}'] for i in range(8)], 'pc': regs['PC'], 'sp': regs['SP'], 'bp': regs['BP'], 'sr': regs['SR'], 'lr': regs['LR'],
            'f': [x == 'true' for x in f.groups()], 'stack': words}


def masm_map(masm, base):
    """Each text address of main.unsafe.masm: its line, its text, and the function it is in; and each label's address.
    `movi rX, symbol` is two words (LUI, ADDIS), a numbered movi one; labels and directives none."""
    at, fn, out, labels = base, None, {}, {}
    for no, raw in enumerate(masm.split('\n'), 1):
        line = raw.split(';')[0].strip()
        if line == '.data':
            break
        if not line or line.startswith('.') or line.startswith(('import', 'export')):
            continue
        if line.endswith(':'):
            labels[line[:-1]] = at
            if not line.startswith('b_'):
                fn = line[:-1]
            continue
        op, _, rest = line.partition(' ')
        args = [a.strip() for a in rest.split(',')] if rest else []
        names = [ASM_NAME.get(op, op.upper())]
        if op in ('movi', 'mov') and len(args) == 2 and re.match(r'^[A-Za-z_]', args[1]) and args[1] not in REGISTERS:
            names = ['LUI', 'ADDIS']
        for k, name in enumerate(names):
            out[at] = {'no': no, 'asm': ' '.join(line.split()), 'fn': fn, 'part': k if len(names) > 1 else None, 'expect': name}
            at += 4
    return out, labels


def lines_map(text):
    marks = []
    for row in text.splitlines():
        p = row.split()
        if p and p[0] == 'line':
            marks.append((int(p[1], 16), int(p[3]), p[4]))
    marks.sort()
    def at(pc):
        best = None
        for a, line, kind in marks:
            if a <= pc:
                best = (line, kind)
        return best
    return at


def symbols(path):
    out = {}
    for row in Path(path).read_text(encoding='utf-8').splitlines():
        if row.startswith('0x'):
            a, name = row.split(None, 1)
            out[name.split('-[')[0]] = int(a, 16)
    head = Path(path).read_text(encoding='utf-8')
    text = re.search(r'# text: 0x([0-9a-f]+) \.\. 0x([0-9a-f]+) \((\d+) bytes\)', head)
    data = re.search(r'# data: 0x([0-9a-f]+) \.\. 0x([0-9a-f]+) \((\d+) bytes\)', head)
    return out, (int(text.group(1), 16), int(text.group(2), 16)), (int(data.group(1), 16), int(data.group(2), 16))


def opcodes(repos):
    """The instruction set as instruction.rs has it: name, code, the mnemonic traces print, immediate bits."""
    src = show(repos, 'runtime/MyEmulator', 'src/instruction.rs')
    body = src[src.index('opcodes! {'):src.index('}', src.index('opcodes! {'))]
    return [[n, int(c, 16), m, int(b)] for n, c, m, b in re.findall(r'(\w+) = (0x[0-9A-F]+), "(\w+)", (\d+);', body)]


def clocks(repos):
    """cpu.v: the EXECUTE case of each opcode, the state it goes on to (a memory wait makes it 3 clocks, FETCH 2), and
    what it writes there; the same for the two memory waits."""
    src = show(repos, 'hardware/verilator', 'cpu.v')
    exe = src[src.index('EXECUTE: begin'):src.index('MEM_READ_WAIT: begin')]
    sets = lambda body: sorted(set(re.findall(r'(r\[\w+\](?:\[\d+\])?|mem_write|mem_read|mem_addr) <= ', body)))   # noqa: E731
    out = {}
    for m in re.finditer(r"((?:6'h[0-9A-F]{2}(?:, )?)+): begin // ([^\n]*)\n(.*?)\n\s*end\n", exe, re.S):
        nxt = re.findall(r'state <= (\w+);', m.group(3))
        for code in re.findall(r"6'h([0-9A-F]{2})", m.group(1)):
            out[int(code, 16)] = {'say': m.group(2).strip(), 'next': nxt, 'sets': sets(m.group(3))}
    waits = {}
    for name in ('MEM_READ_WAIT', 'MEM_WRITE_WAIT'):
        body = src[src.index(f'{name}: begin'):]
        body = body[:body.index('state <= FETCH;')]
        waits[name] = sets(body)
    fetch = src[src.index('FETCH: begin'):src.index('EXECUTE: begin')]
    reset = re.search(r"r\[8\] <= 32'h([0-9A-F_]+); // PC", src)
    return out, waits, sets(fetch), int(reset.group(1).replace('_', ''), 16)


def main():
    t0 = time.monotonic()
    repos = pins()
    masm, lines_text = check_firmware(repos)
    t_check = time.monotonic() - t0
    syms, text, data = symbols(ROOT / 'build' / 'firmware_linked.mbin.map')
    image = FW.read_bytes()
    word_at = lambda a: int.from_bytes(image[a:a + 4], 'big')   # noqa: E731
    kmap, _ktext, _kdata = symbols(ROOT / 'build' / 'kernel_linked.mbin.map')
    kmap_rows = [(int(a, 16), name) for a, name in (r.split(None, 1) for r in (ROOT / 'build' / 'kernel_linked.mbin.map').read_text(encoding='utf-8').splitlines() if r.startswith('0x'))]

    SANDBOX.mkdir(parents=True, exist_ok=True)
    disk = SANDBOX / 'disk.img'
    subprocess.run(['cp', '--sparse=always', str(ROOT / 'build' / 'disk.img'), str(disk)], check=True)
    runs, t_emu = 0, 0.0
    try:
        # the whole stretch, instruction by instruction: from power-on to the kernel's first LUI and ADDIS
        out, dt = emu(disk, '--trace', '--step', '24881')
        runs, t_emu = 1, dt
        ins, said = trace_of(out)
        again, _ = emu(disk, '--trace', '--step', '24881')
        runs, t_emu = 2, t_emu + _
        if again != out:
            sys.exit('two runs of the same steps differ: the run is not deterministic')
        first_f = min(n for n, s in said.items() if s)
        ret = next(i for i in ins if i['op'] == 'MOV' and i['r1'] == 8 and i['r2'] == 12 and i['n'] > first_f)
        lui_k = next(i for i in ins if i['pc'] >= 0x100000 and i['op'] == 'LUI')
        keep = sorted(set(range(0, 65)) | set(range(ret['n'] - 18, ret['n'] + 1)) | {lui_k['n'] - 1, lui_k['n'], lui_k['n'] + 1})
        jump = [i for i in ins if i['pc'] in (syms['jump_to_kernel'], syms['jump_to_kernel'] + 4)]
        keep = sorted(set(keep) | {j['n'] for j in jump} | {jump[0]['n'] - 1})
        states = {}
        for k in keep:
            o, dt = emu(disk, '--step', str(k), '--mem', hex(STACK_LO), str(STACK_LEN))
            runs, t_emu = runs + 1, t_emu + dt
            states[k] = state_of(o)
    finally:
        disk.unlink(missing_ok=True)

    # where each instruction comes from: the compiler's assembly and the source line
    mm, labels = masm_map(masm, syms['print_str'])
    src_line = lines_map(lines_text)
    stub = show(repos, 'system/MyFirmware', 'src/boot/stub.masm').split('\n')
    jmp = show(repos, 'system/MyFirmware', 'src/fw/jump.masm').split('\n')
    by_hand = {0: ('stub', stub, 'call main_fw_main'), 4: ('stub', stub, 'halt'),
               syms['jump_to_kernel']: ('jump', jmp, 'movi r1, 0x00100000'), syms['jump_to_kernel'] + 4: ('jump', jmp, 'mov pc, r1')}
    for i in ins:
        if i['pc'] in by_hand:
            f, lines, want = by_hand[i['pc']]
            i['file'], i['asm'], i['no'] = f, want, next(n for n, l in enumerate(lines, 1) if want in l)
        elif i['pc'] in mm:
            m = mm[i['pc']]
            if m['expect'] != i['op']:
                sys.exit(f"{i['pc']:#x}: the trace ran {i['op']} where main.unsafe.masm line {m['no']} says {m['asm']}: the map is wrong")
            i.update(file='main', asm=m['asm'], no=m['no'], fn=m['fn'], part=m['part'])
            sl = src_line(i['pc'])
            if sl:
                i['line'], i['kind'] = sl
    by_n = {i['n']: i for i in ins}
    # what the stretch spent: the first character's 57, the first print_str, the division on line 70
    call_ps = next(i['n'] for i in ins if i['op'] == 'CALL' and i['n'] > 1)
    within = [i for i in ins if call_ps < i['n'] <= ret['n']]
    checks = [i['n'] for i in within if i['pc'] == labels['b_L_while_cond_1']]
    bodies = [i['n'] for i in within if i['pc'] == labels['b_L_while_body_1']]
    div = [i['n'] for i in ins if i.get('line') == 70 and i.get('kind') == 'arith']
    serial = [[n, s] for n, s in sorted(said.items())]
    first_line = ''.join(s for n, s in serial if n <= ret['n'])
    # the kernel's first LUI and ADDIS: the address they make, its name in the kernel's map, and what is there
    kimage = (ROOT / 'build' / 'kernel_linked.mbin').read_bytes()
    kbase = kmap_rows[0][0]
    kword = lambda a: int.from_bytes(kimage[a - kbase:a - kbase + 4], 'big')   # noqa: E731
    made = states[lui_k['n'] + 1]['r'][lui_k['r1']]
    kname = next(name for a, name in kmap_rows if a == made)
    kstr = kimage[kword(made) - kbase:kword(made) - kbase + kword(made + 4)].decode('ascii')
    out = {
        'title': 'CPU：読むコードと、追う 57 命令',
        'date': datetime.now().astimezone().isoformat(timespec='seconds'),
        'sources': sources(repos, '', 'runtime/MyEmulator', 'system/MyFirmware', 'system/MyOS', 'toolchain/MyLangCompiler', 'toolchain/MyAssembler',
                           'toolchain/MyLinker', 'hardware/verilator'),
        'code': cut(EXCERPTS, repos),
        'ins': [by_n[k] for k in sorted(by_n) if k in states or k in (ret['n'] + 1,)],
        'states': {str(k): v for k, v in states.items()},
        'run': {
            'end': len(ins), 'first_f': first_f, 'call_ps': call_ps,
            'ret': ret['n'], 'ret_to': by_n[ret['n'] + 1]['pc'] if ret['n'] + 1 in by_n else None,
            'checks': [checks[0], checks[1], checks[-1]], 'n_checks': len(checks), 'bodies': [bodies[0], bodies[-1]], 'n_bodies': len(bodies),
            'per_char': checks[1] - checks[0], 'labels': {k: labels[k] for k in ('b_L_while_cond_1', 'b_L_while_body_1', 'b_L_while_end_1')},
            'div': [div[0], div[-1], len(div)] if div else None,
            'div_ops': [[by_n[n]['op'], by_n[n]['r1'], by_n[n]['r2']] for n in div],
            'jump': [j['n'] for j in jump], 'kernel_lui': lui_k['n'],
            'serial': serial[:40], 'first_line': first_line,
            'runs': runs, 'emu_s': round(t_emu, 2), 'check_s': round(t_check, 2),
        },
        'fw': {
            'size': len(image), 'text': list(text), 'data': list(data),
            'syms': {k: syms[k] for k in ('__START__', 'print_str', 'load_block', 'main_fw_main', 'jump_to_kernel', 'SERIAL_TX_ADDR', 'sv_0', 's_0')},
            'words': {hex(a): word_at(a) for a in (syms['SERIAL_TX_ADDR'], syms['sv_0'], syms['sv_0'] + 4, syms['s_0'])},
            's0': image[syms['s_0']:syms['s_0'] + word_at(syms['sv_0'] + 4)].decode('ascii'),
        },
        'kernel': {'made': made, 'name': kname, 'text': kstr, 'banner': kmap['kernel_boot_banner'], 'base': kbase},
        'isa': {'ops': opcodes(repos)},
    }
    cl, waits, fetch, reset_pc = clocks(repos)
    out['isa']['cpuv'] = {str(k): v for k, v in cl.items()}
    out['isa']['cpuv_waits'] = waits
    out['isa']['cpuv_fetch'] = fetch
    out['isa']['cpuv_reset_pc'] = reset_pc
    src = show(repos, 'runtime/MyEmulator', 'src/constants.rs')
    out['isa']['ram_size'] = int(re.search(r'pub const RAM_SIZE: u32 = (0x[0-9A-F_]+);', src).group(1).replace('_', ''), 16)
    out['isa']['io_base'] = int(re.search(r'pub const IO_BASE: u32 = (0x[0-9A-F_]+);', src).group(1).replace('_', ''), 16)
    out['isa']['sr_bits'] = {k: int(v) for k, v in re.findall(r'pub const SR_(\w+): u32 = 1 << (\d+);', src)}
    app = show(repos, 'runtime/MyEmulator', 'src/app.rs')
    out['isa']['load_address'] = int(re.search(r'const LOAD_ADDRESS: u32 = (0x[0-9A-F_]+);', app).group(1).replace('_', ''), 16)
    out['code'].update(masm_code(masm))
    OUT.mkdir(exist_ok=True)
    (OUT / 'chapter.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f"wrote {OUT / 'chapter.json'}: {len(out['code'])} excerpts, {len(ins):,} instructions traced, f at {first_f}, "
          f"print_str back at {ret['n']:,}; {runs} emulator runs in {t_emu:.1f} s, the firmware check {t_check:.1f} s, "
          f"{time.monotonic() - t0:.1f} s in all")


def masm_code(masm):
    lines = masm.split('\n')
    out = {}
    for key, specs in MASM_EXCERPTS.items():
        pieces = []
        for spec in specs:
            a, b = piece(lines, spec, f'build/{MASM}')
            # the compiler writes each function's source path in full; keep it relative to the repository
            pieces.append({'start': a + 1, 'lines': [ln.replace(f'{ROOT}/', '') for ln in lines[a:b + 1]]})
        out[key] = {'repo': '', 'path': f'build/{MASM}', 'lang': 'masm', 'pieces': pieces, 'sha': '', 'url': None,
                    'label': 'mlc が書いたアセンブリ（make build の出力）'}
    return out


if __name__ == '__main__':
    main()
