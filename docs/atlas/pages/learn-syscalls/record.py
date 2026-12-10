"""Records what the chapter 「システムコール」 shows: the code it reads, the syscalls it follows, and the exercises.

The code is cut from the commits the root pins (git show, not the working tree), by what the lines say, with
_course/excerpts.py, so the excerpts follow the code when it moves; a marker that no longer matches stops this.

The event is the whole map's run (docs/atlas/pages/whole/data/films.json): x typed into the Editor. The Editor's
title request reaches the OS as one syscall, OS_CALL REQUEST, and the Editor then waits for the reply with
WAIT_NOTIFICATION. films.json has every call the kernel made in those syscalls, with its instructions; it has no
registers and no memory. So this runs the same scene again (the build's images on a copy of its disk, the Editor
raised, its text clicked, x typed with every call traced, as record_films.py does) with MYEMU_IRQ_CHECK set: at
each iret the emulator then prints the SP and SR the trap saved and r1, r2 before and after, for every syscall of
the run. The timer follows the wall clock, so a run is not the same instruction for instruction, and other seats
(the Terminal) sometimes wake in it: this checks that the Editor made the same syscalls as in films.json, that the
REQUEST and the first REPLY made the same calls, and the WAIT_NOTIFICATION the same up to blocking the thread, and
stops otherwise. Where the guest stands still (after input.key.type, wherever that is, and at the end) it reads
physical memory with memory.read, which changes nothing: the Editor's thread, the frame on its kernel stack, its
stack page through its page tables, and the gateway's copy of the title. The addresses the Editor's code passed
(r6, r7) follow from the recorded SP and the frame sizes in the compiled code (build/user/obj/editor); the frames
found in memory confirm the sizes.

The exercises run as the reader runs them: sc.py (this folder) for five syscalls, and MyProfiler's trace with the
counting snippet the page shows.

    python3 docs/atlas/pages/learn-syscalls/record.py                 # about two minutes: the scene, sc.py x5, a trace
    python3 docs/atlas/pages/learn-syscalls/record.py --keep DIR      # and keep the raw run in DIR
    python3 docs/atlas/pages/learn-syscalls/record.py --raw DIR       # only re-read a kept run (and its exercises)
"""
from __future__ import annotations

import argparse
import datetime
import json
import os as _os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / 'data'
WHOLE = HERE.parent / 'whole'
SANDBOX = ROOT / 'build' / 'course-sandbox' / 'learn-syscalls'
sys.path.insert(0, str(HERE.parent / '_course'))
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
sys.path.insert(0, str(WHOLE))
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True
from excerpts import cut, pins, show, sources  # noqa: E402
from myprofiler import session, trace  # noqa: E402

MYEMU = ROOT / 'runtime' / 'MyEmulator' / 'target' / 'release' / 'myemu'
TRACE_OUT = '/tmp/syscalls-trace.json'     # the path the page's exercise writes to
SC_RUNS = [(10, None), (10, 0x50000000), (10, 0x00100000), (99, None), (4, None)]
FRAME = ['r7', 'r6', 'r5', 'r4', 'r3', 'r2', 'r1', 'r0', 'bp', 'lr', 'SR*', 'PC*', 'bp*', 'lr*', 'SR', 'PC']
# Option<Thread> in g_threads, a word each (see docs/atlas/pages/learn-memory/record.py): the tag; tid; owner (tag,
# pid); state (tag, then Blocked's WaitReason: tag, Sleep 1, Notification 3, Join 1, Futex 3, then Exiting 1,
# Zombie 1); saved_kernel_sp; saved_user_sp; kernel_stack (base, bytes, owned); user_stack (tag, slot, base,
# bytes); joiner_tid (tag, tid); notification_pending; notification_armed; wake_result.
THREAD_WORDS = 30
THREAD_FIELDS = {'some': 0, 'tid': 1, 'owner_user': 2, 'owner_pid': 3, 'state': 4, 'wait': 5, 'wait_mask': 7, 'wait_deadline': 8,
                 'wait_syscall': 9, 'saved_kernel_sp': 16, 'saved_user_sp': 17, 'kstack_base': 18, 'kstack_bytes': 19,
                 'pending': 27, 'armed': 28, 'wake_result': 29}
PROC_WORDS = 17
GATEWAY_FIELDS = ['reply_ch', 'event_ch', 'events_bound', 's0', 's1', 'out', 'out_user', 'out_cap', 'result', 'result_user', 'result_size', 'pending']

EMU, KER, OS_, SDK, STD = 'runtime/MyEmulator', 'system/MyKernel', 'system/MyOS', 'system/MyAppFramework', 'toolchain/MyStdLib'
# id: (repository, file, [pieces], language); the pieces are _course/excerpts.py's.
EXCERPTS = {
    # 1. the Editor asks: the SDK, the standard library's stub, the numbers
    'sdk.send_text': (SDK, 'src/elements.mln', [('fn', 'void send_text(NodeId id, str value)')], 'mln'),
    'sdk.request': (SDK, 'src/runtime/transport.unsafe.mln', [('fn', 'i32 service_value(i32 service_number, i32 args)'),
                                                               ('lines', 'export i32 request(borrow Request m) {', 'wait_for(TransportSignal::REQUEST_SPACE);', 1)], 'mln'),
    'std.call': (STD, 'platform/myos/service.unsafe.mln', [('fn', 'export Result<i32, SyscallFailure> call(i32 service, i32 args)')], 'mln'),
    'std.os_call': (STD, 'platform/myos/syscall.masm', [('lines', '; MyOS syscall bindings', '; stubs copy r2 through an explicit out pointer'),
                                                        ('lines', '; SyscallStatus os_call(i32 service', '  mov pc, lr')], 'masm'),
    'c.syscall': ('', 'contracts/myos/syscall.contract.mln', [('lines', 'export enum Syscall {', 'FUTEX_WAKE,', 1)], 'mln'),
    'emu.user_ops': (EMU, 'src/machine/cpu_exec.rs', [('lines', 'if self.is_user_mode() {', '                _ => {}', 2)], 'rust'),
    # 2. the trap
    'emu.syscall': (EMU, 'src/machine/cpu_exec.rs', [('lines', 'Opcode::Syscall => {', 'Opcode::Syscall => {', 3)], 'rust'),
    'emu.raise_trap': (EMU, 'src/machine/interrupt_controller.rs', [('fn', 'pub fn raise_trap(&mut self, cause: u32)')], 'rust'),
    'emu.step': (EMU, 'src/machine/run_loop.rs', [('lines', 'self.try_dispatch_irq()?;', 'self.try_dispatch_irq()?;'),
                                                  ('lines', 'self.cpu.program_counter = pc.wrapping_add(4);', 'match self.execute_instruction(&inst) {')], 'rust'),
    'emu.trap': (EMU, 'src/machine/interrupts.rs', [
        ('lines', 'pub(super) fn try_dispatch_irq', 'let vector = self.bus_read_physical(IRQ_VECTOR_ADDR);'),
        ('lines', 'let was_user = self.is_user_mode();', '.checked_sub(8)'),
        ('lines', 'if let Some(cause) = trap {', 'if let Some(cause) = trap {', 2),
        ('lines', 'self.write_prepared_word(pc_addr, self.cpu.program_counter);', 'self.cpu.program_counter = vector;')], 'rust'),
    # 3. the entry and the frame
    'k.entry': (KER, 'src/kernel/irq_dispatch.unsafe.mln', [('fn', 'export void entry()')], 'mln'),
    'k.frame': (KER, 'src/arch/irq_frame.unsafe.mln', [('lines', '// Offsets from the saved SP:', '//   +60  PC   pushed by the CPU, restored by iret')], 'mln'),
    'k.dispatch': (KER, 'src/kernel/irq_dispatch.unsafe.mln', [
        ('lines', 'export void dispatch(i32 sp) {', 'mem.write_word(IRQ_CAUSE_ADDR, cause);'),
        ('lines', 'if (cause & IRQ_CAUSE_SYSCALL) {', 'irq_resume(sp);', 1)], 'mln'),
    # 4. the number
    'k.args': (KER, 'src/arch/irq_frame.unsafe.mln', [('lines', f'export i32 {f}(i32 sp)', f'export i32 {f}(i32 sp)') for f in ('syscall_number', 'syscall_arg1', 'syscall_arg2', 'syscall_arg3')], 'mln'),
    'k.sys_dispatch': (KER, 'src/kernel/syscall.unsafe.mln', [
        ('lines', 'export Result<DispatchOutcome, SyscallError> dispatch(i32 sp) {', 'user_access.begin();'),
        ('lines', 'if (sys_nr == Syscall::EXIT) {', 'if (sys_nr == Syscall::EXIT) {'),
        ('lines', 'if (sys_nr == Syscall::READ) {', 'if (sys_nr == Syscall::READ) {'),
        ('lines', 'if (sys_nr == Syscall::WRITE) {', 'if (sys_nr == Syscall::WRITE) {'),
        ('lines', 'if (sys_nr == Syscall::SBRK) {', 'if (sys_nr == Syscall::SBRK) {'),
        ('lines', 'if (sys_nr == Syscall::YIELD) {', 'if (sys_nr == Syscall::YIELD) {'),
        ('lines', 'if (sys_nr == Syscall::SPAWN) {', 'if (sys_nr == Syscall::SPAWN) {'),
        ('lines', 'if (sys_nr == Syscall::OS_CALL) {', 'Result<i32, OsServiceError> result = g_os_handler(pid, arg1, UserAddress(arg2));'),
        ('lines', 'if (sys_nr == Syscall::WAIT_NOTIFICATION) {', 'if (sys_nr == Syscall::WAIT_NOTIFICATION) {'),
        ('lines', 'return Err(SyscallError::UnknownSyscall);', 'return Err(SyscallError::UnknownSyscall);')], 'mln'),
    'k.os_handler': (KER, 'src/kernel/syscall.unsafe.mln', [
        ('lines', 'fn(Pid pid, i32 service, UserAddress args) -> Result<i32, OsServiceError> g_os_handler = no_os_services;',
         'fn(Pid pid, i32 service, UserAddress args) -> Result<i32, OsServiceError> g_os_handler = no_os_services;'),
        ('lines', ' * Registers the OS_CALL handler: every service the OS offers a process', 'g_os_handler = handler;', 1)], 'mln'),
    'os.router': (OS_, 'src/syscall/router.unsafe.mln', [('lines', 'Result<i32, OsServiceError> handle(Pid pid, i32 service, UserAddress args) {', 'if (service == OsService::REPLY) {', -1),
                                                         ('lines', 'export void init() {', 'syscall.set_os_handler(handle);', 1)], 'mln'),
    'c.services': ('', 'contracts/myos/services.contract.mln', [('lines', 'export enum OsService {', 'POLL,')], 'mln'),
    # 5. the app's addresses
    'k.user_access': (KER, 'src/kernel/user_access.unsafe.mln', [('lines', '// A process names its memory to a syscall by address', '// one at a time, so one refusal is pending at most.')], 'mln'),
    'os.gateway': (OS_, 'src/ipc/gateway.unsafe.mln', [('lines', '    Request request;', '    gateway_slots[i].pending = true;', 1),
                                                        ('fn', 'bool read_user_request(Pid caller, UserAddress user_request, Request *request)')], 'mln'),
    'k.check': (KER, 'src/kernel/user_access.unsafe.mln', [('fn', 'export bool check(Pid pid, UserAddress addr, i32 length, UserAccess access)')], 'mln'),
    'k.walk': (KER, 'src/mm/mmu.unsafe.mln', [('fn', 'export Option<i32> user_mapping(i32 pd_addr, i32 vaddr)'),
                                              ('lines', 'export bool user_range_has_flags(i32 pd_addr, i32 addr, i32 bytes, i32 required) {', '    return true;', 1)], 'mln'),
    'k.copy': (KER, 'src/kernel/user_access.unsafe.mln', [('fn', 'bool copy(Pid pid, UserAddress user, char *kernel, i32 length, UserAccess access)')], 'mln'),
    'os.strings': (OS_, 'src/ipc/gateway.unsafe.mln', [('fn', 'bool copy_request_strings(Pid caller, i32 slot_index, Request *request)')], 'mln'),
    # 6. the answer
    'k.os_call_end': (KER, 'src/kernel/syscall.unsafe.mln', [('lines', '// The handler checked every range the call names through user_access;', '        return Ok(outcome);')], 'mln'),
    'k.set_return': (KER, 'src/arch/irq_frame.unsafe.mln', [('fn', 'export void set_syscall_return(i32 sp, SyscallStatus status, i32 value)')], 'mln'),
    'k.resume': (KER, 'src/arch/irq_trampoline.masm', [('label', 'irq_resume')], 'masm'),
    'emu.iret': (EMU, 'src/machine/cpu_exec.rs', [('lines', 'Opcode::Iret => {', 'self.restore_status_register(sr);')], 'rust'),
    'c.status': ('', 'contracts/myos/syscall.contract.mln', [('lines', ' * Transport status returned by every syscall that resumes its caller.', 'UnknownSyscall,'),
                                                             ('lines', 'BadAddress,', 'BadAddress,')], 'mln'),
    # 7. waiting
    'sdk.wait_for': (SDK, 'src/runtime/transport.unsafe.mln', [('fn', 'void wait_for(i32 mask)'),
                                                               ('lines', 'i32 r[2];', 'return r[0];')], 'mln'),
    'std.wait': (STD, 'platform/myos/syscall.masm', [('lines', '; SyscallStatus sys_wait_notification(', '  mov pc, lr')], 'masm'),
    'os.reply': (OS_, 'src/ipc/gateway.unsafe.mln', [('lines', 'export bool reply(Pid pid, UserAddress user_out) {', 'scheduler.disarm_notification(TransportSignal::REPLY);')], 'mln'),
    'k.wait': (KER, 'src/kernel/syscall.unsafe.mln', [('lines', 'if (sys_nr == Syscall::WAIT_NOTIFICATION) {', 'return Ok(outcome);')], 'mln'),
    'k.wait_notification': (KER, 'src/kernel/scheduler.unsafe.mln', [('fn', 'export i32 wait_notification(i32 sp, i32 mask, i32 *notification_out)')], 'mln'),
    'k.notify': (KER, 'src/kernel/thread.unsafe.mln', [('lines', 'export void notify(i32 slot, i32 mask) {', 'i32 matched = t.notification_armed & mask;'),
                                                       ('lines', 'Notification(wait) -> ({', 'irq_frame.set_syscall_return(t.saved_kernel_sp, SyscallStatus::Ok, reason);', 1)], 'mln'),
    # 8. a bad number, a bad address
    'k.irq_err': (KER, 'src/kernel/irq_dispatch.unsafe.mln', [('lines', 'Err(error) -> ({ irq_frame.set_syscall_return(sp, syscall.error_status(error), 0); });',
                                                               'Err(error) -> ({ irq_frame.set_syscall_return(sp, syscall.error_status(error), 0); });')], 'mln'),
    'k.refuse': (KER, 'src/kernel/user_access.unsafe.mln', [('fn', 'void refuse(UserAddress at)')], 'mln'),
    'k.bad_address': (KER, 'src/kernel/syscall.unsafe.mln', [('fn', 'DispatchOutcome bad_address(i32 sp, UserAddress address)')], 'mln'),
    'os.log': (OS_, 'src/syscall/router.unsafe.mln', [('lines', 'if (service == OsService::LOG) {', 'debug.println(g_log_line.as_str());', 2)], 'mln'),
}


# ---- the facts the chapter reads from the code ----

def enum_values(text, name):
    """`export enum Name { A = 1, B, C(...), ... }` as [(value, name)], in order; payloads ignored."""
    body = re.search(r'enum\s+' + name + r'\s*\{(.*?)\n\}', text, re.S)
    if not body:
        raise SystemExit(f'no enum {name}')
    out, value = [], 0
    for line in body.group(1).splitlines():
        line = re.sub(r'//.*', '', line).strip()
        if not line or line.startswith('*') or line.startswith('/*'):
            continue
        m = re.match(r'([A-Z_][A-Za-z0-9_]*)\s*(?:\(.*?\))?\s*(?:=\s*(\d+))?\s*,?$', line)
        if not m:
            continue
        if m.group(2):
            value = int(m.group(2))
        out.append([value, m.group(1)])
        value += 1
    return out


def constant(text, name, where):
    m = re.search(r'\b(?:i32|u32)\s+' + name + r'\s*[=:]\s*(?:u32\s*=\s*)?(0x[0-9A-Fa-f_]+|\d+)', text)
    if not m:
        raise SystemExit(f'{where}: no constant {name}')
    return int(m.group(1).replace('_', ''), 0)


def facts(repos):
    c = {}
    sc = show(repos, '', 'contracts/myos/syscall.contract.mln')
    c['Syscall'] = enum_values(sc, 'Syscall')
    c['SyscallStatus'] = enum_values(sc, 'SyscallStatus')
    c['OsService'] = enum_values(show(repos, '', 'contracts/myos/services.contract.mln'), 'OsService')
    c['TransportSignal'] = enum_values(show(repos, '', 'contracts/myapp/message.contract.mln'), 'TransportSignal')
    disp = show(repos, KER, 'src/kernel/irq_dispatch.unsafe.mln')
    for name in ('IRQ_CAUSE_ADDR', 'IRQ_CAUSE_TIMER', 'IRQ_CAUSE_MOUSE', 'IRQ_CAUSE_SERIAL', 'IRQ_CAUSE_SSD', 'IRQ_CAUSE_SYSCALL', 'IRQ_CAUSE_PAGE_FAULT',
                 'IRQ_CAUSE_PRIVILEGE_VIOLATION', 'IRQ_CAUSE_KEYBOARD', 'IRQ_CAUSE_ILLEGAL_INSTRUCTION', 'IRQ_CAUSE_AUTOMATION'):
        c[name] = constant(disp, name, 'irq_dispatch')
    # the kernel's dispatch: which numbers it has a branch for, in the order it tests them
    sysd = show(repos, KER, 'src/kernel/syscall.unsafe.mln')
    body = sysd[sysd.index('export Result<DispatchOutcome, SyscallError> dispatch(i32 sp) {'):]
    c['dispatch_order'] = re.findall(r'if \(sys_nr == Syscall::(\w+)\)', body)
    router = show(repos, OS_, 'src/syscall/router.unsafe.mln')
    rb = router[router.index('Result<i32, OsServiceError> handle('):]
    c['service_order'] = re.findall(r'if \(service == OsService::(\w+)\)', rb[:rb.index('\n}')])
    frame = show(repos, KER, 'src/arch/irq_frame.unsafe.mln')
    c['frame'] = [[int(m.group(1)), m.group(2), m.group(3).strip()] for m in re.finditer(r'//\s+\+(\d+)\s+(\w+)\s*(.*)', frame)]
    for name in ('SAVED_R1', 'SAVED_R2', 'SAVED_R5', 'SAVED_R6', 'SAVED_R7', 'CPU_SR', 'CPU_PC', 'FRAME_BYTES'):
        c[name] = constant(frame.replace('const i32', 'i32'), name, 'irq_frame')
    consts = show(repos, EMU, 'src/constants.rs')
    for name in ('IO_BASE',):
        m = re.search(r'pub const ' + name + r': u32 = (0x[0-9A-Fa-f_]+)', consts)
        c['emu.' + name] = int(m.group(1).replace('_', ''), 16)
    for name, off in (('IRQ_VECTOR_ADDR', 'IO_BASE \\+ (0x[0-9A-Fa-f]+)'), ('IRQ_CAUSE_ADDR', 'IO_BASE \\+ (0x[0-9A-Fa-f]+)'),
                      ('KERNEL_SP_ADDR', 'IO_BASE \\+ (0x[0-9A-Fa-f]+)'), ('MMU_PDBR_ADDR', 'IO_BASE \\+ (0x[0-9A-Fa-f]+)')):
        m = re.search(r'pub const ' + name + r': u32 = ' + off, consts)
        if not m:
            raise SystemExit(f'constants.rs: no {name}')
        c['emu.' + name] = c['emu.IO_BASE'] + int(m.group(1), 16)
    for name in ('SR_IE', 'SR_USER'):
        m = re.search(r'pub const ' + name + r': u32 = 1 << (\d+);', consts)
        c['emu.' + name] = 1 << int(m.group(1))
    m = re.search(r'pub const IRQ_CAUSE_SYSCALL: u32 = 1 << (\d+);', consts)
    c['emu.IRQ_CAUSE_SYSCALL'] = 1 << int(m.group(1))
    ins = show(repos, EMU, 'src/instruction.rs')
    c['opcodes'] = {m.group(2): int(m.group(1), 16) for m in re.finditer(r'\w+ = (0x[0-9A-F]+), "(\w+)", \d+;', ins)}
    loader = show(repos, KER, 'src/kernel/loader.unsafe.mln')
    c['KSTACK_BYTES'] = constant(loader, 'KSTACK_BYTES', 'loader')
    c['USER_STACK_TOP'] = constant(loader, 'USER_STACK_TOP', 'loader')
    gw = show(repos, OS_, 'src/ipc/gateway.unsafe.mln')
    c['S0_CAP'] = constant(gw, 'S0_CAP', 'gateway')
    c['REQUEST_WORDS'] = int(re.search(r'User-space address of a (\d+)-word Request', gw).group(1))
    if c['SAVED_R1'] != 24 or c['SAVED_R2'] != 20 or c['FRAME_BYTES'] != 64:
        raise SystemExit('the frame changed: update FRAME')
    return c


# ---- the Editor's code, as the build has it ----

def symbol_map(image):
    out = {}
    for line in image.with_name(image.name + '.map').read_text(encoding='utf-8').splitlines():
        if line.startswith('0x'):
            address, _, symbol = line.partition(' ')
            out[symbol] = int(address, 16)
    return out


def image_words(image, start, count):
    data = image.read_bytes()
    word = lambda at: int.from_bytes(data[at:at + 4], 'big')  # noqa: E731
    entry, text_offset = word(8), word(12)
    base = entry & ~0xFFF
    return [word(text_offset + start - base + 4 * i) for i in range(count)]


def frame_sizes(obj):
    """Each function's frame from the compiler's output: `addis sp, -N` after `mov bp, sp`, and where a local is."""
    def body(path, label):
        # from the function's label to the next function's (a label with a .func line under it)
        text = path.read_text(encoding='utf-8')
        start = text.index(f'\n{label}:\n')
        nxt = re.search(r'\n[A-Za-z_][\w.$]*:\n\s*\.func ', text[start + 2:])
        return text[start:start + 2 + (nxt.start() if nxt else len(text))]
    t = obj / 'system/MyAppFramework/src/runtime/transport.unsafe.masm'
    r = obj / 'system/MyAppFramework/src/runtime/runtime.unsafe.masm'
    e = obj / 'system/MyAppFramework/src/elements.masm'
    s = obj / 'toolchain/MyStdLib/platform/myos/service.unsafe.masm'
    out = {}
    for name, path, label in (('call', s, 'myos_service_call'), ('service_value', t, 'service_value'), ('request', t, 'app_transport_request'),
                              ('send', r, 'runtime_send'), ('send_text', e, 'send_text'), ('wait_for', t, 'wait_for')):
        b = body(path, label)
        m = re.search(r'push lr\n\s*push bp\n\s*mov bp, sp\n\s*addis sp, -(\d+)', b)
        if not m:
            raise SystemExit(f'{label}: no frame prologue in {path.name}')
        locals_ = {}
        for lm in re.finditer(r"; (?:store r1 to var|address of) '(\w+)'\n\s*mov\s+r[13],\s*bp\n\s*addis r[13], -(\d+)", b):
            locals_.setdefault(lm.group(1), int(lm.group(2)))
        for lm in re.finditer(r"; store parameter '(\w+)' from register (r\d)\n\s*mov\s+r3, bp\n\s*addis r3, -(\d+)", b):
            locals_.setdefault(lm.group(1), int(lm.group(3)))
        out[name] = {'size': int(m.group(1)), 'locals': locals_, 'hidden_push': 'mov r4, sp' in b}
    return out


def derive(sp_request, sp_wait, frames):
    """The addresses the Editor's code passed, from the SP the trap saved and the frames above it. A call pushes nothing
    that stays (the arguments go through r5..r7), except service_value's hidden pointer for the Result it gets back."""
    call = frames['call']
    bp_call = sp_request + call['size']                       # os_call is a leaf: SP is myos_service.call's after its prologue
    bp_sv = bp_call + 8 + (4 if frames['service_value']['hidden_push'] else 0) + frames['service_value']['size']
    bp_req = bp_sv + 8 + frames['request']['size']
    bp_send = bp_req + 8 + frames['send']['size']
    bp_st = bp_send + 8 + frames['send_text']['size']
    request = bp_st - frames['send_text']['locals']['request']
    out = {'sp': sp_request, 'bp_call': bp_call, 'value': bp_call - call['locals']['value'], 'bp_service_value': bp_sv,
           'bp_request': bp_req, 'm': bp_req - frames['request']['locals']['m'], 'r': bp_req - frames['request']['locals']['r'],
           'bp_send': bp_send, 'bp_send_text': bp_st, 'request': request, 'hidden': bp_sv - 24}
    wf = frames['wait_for']
    bp_wf = bp_req - frames['request']['size'] - 8           # request() calls wait_for from the SP it calls service_value from
    out['wait'] = {'sp': sp_wait, 'bp': bp_wf, 'notification': bp_wf - wf['locals']['notification']}
    if out['wait']['notification'] != sp_wait or bp_wf - wf['size'] != sp_wait:
        raise SystemExit(f'wait_for\'s frame does not put notification at the SP the trap saved: {out["wait"]}')
    return out


# ---- running the scene ----

class Memory:
    def __init__(self, os):
        self.os = os
        self.requests = 0

    def read(self, address, length):
        out = b''
        while length > 0:
            n = min(length, 65536)
            self.requests += 1
            out += bytes.fromhex(self.os._request('memory.read', {'address': address, 'length': n})['hex'])
            address += n
            length -= n
        return out

    def words(self, address, count):
        b = self.read(address, 4 * count)
        return [int.from_bytes(b[i:i + 4], 'big') for i in range(0, len(b), 4)]


def kernel_symbol(symbols, name):
    hits = [a for s, a in symbols.items() if s == name or s.startswith(name + trace.PRIVATE_MARK)]
    if len(hits) != 1:
        raise SystemExit(f'kernel map: {name} is at {len(hits)} places')
    return hits[0]


def read_editor(mem, at, editor_slot):
    """The Editor's thread, its kernel stack's frame, its stack page and directory entries, the gateway's copy."""
    t = mem.words(at['threads'] + editor_slot * THREAD_WORDS * 4, THREAD_WORDS)
    tcb = {k: t[i] for k, i in THREAD_FIELDS.items()}
    if not tcb['some'] or not tcb['owner_user'] or tcb['kstack_bytes'] <= 0:
        raise SystemExit(f'thread slot {editor_slot} does not read as a user thread: {tcb}; update THREAD_FIELDS')
    top = tcb['kstack_base'] + tcb['kstack_bytes']
    frame = mem.words(top - 64, 16)
    procs = mem.words(at['procs'], 16 * PROC_WORDS)
    pdbr = next((procs[s * PROC_WORDS + 11] for s in range(16) if procs[s * PROC_WORDS] and procs[s * PROC_WORDS + 1] == tcb['owner_pid']), None)
    if pdbr is None:
        raise SystemExit(f'no process {tcb["owner_pid"]} in g_procs')
    page = 0x7FFFF000
    pde = mem.words(pdbr + (page >> 22) * 4, 1)[0]
    pte = mem.words((pde & 0xFFFFF000) + ((page >> 12) & 0x3FF) * 4, 1)[0]
    stack = mem.read(pte & 0xFFFFF000, 4096).hex() if pte & 1 else None
    slot = next(s for s in range(16) if procs[s * PROC_WORDS] and procs[s * PROC_WORDS + 1] == tcb['owner_pid'])
    g = mem.words(at['gateway'] + slot * len(GATEWAY_FIELDS) * 4, len(GATEWAY_FIELDS))
    gateway = dict(zip(GATEWAY_FIELDS, g))
    gateway['s0_bytes'] = mem.read(gateway['s0'], 64).hex() if gateway['s0'] else None
    return {'tcb': tcb, 'kstack_top': top, 'frame_at': top - 64, 'frame': frame, 'pdbr': pdbr, 'pde': pde, 'pte': pte,
            'stack_page': stack, 'gateway': gateway, 'gateway_slot': slot}


def drive(run, programs, editor_slot_hint=3):
    """Types x into the Editor with every call traced and MYEMU_IRQ_CHECK set, as record_films.drive does, and reads
    the Editor where the guest stands still. Leaves trace.json and meta.json in run."""
    sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
    from mydomtester import MyOS, expect  # noqa: E402
    ks = symbol_map(run / 'kernel_linked.mbin')
    at = {'threads': kernel_symbol(ks, 'g_threads'), 'procs': kernel_symbol(ks, 'g_procs'), 'gateway': kernel_symbol(ks, 'gateway_slots')}
    nxt = min(a for a in ks.values() if a > at['gateway'])
    if nxt - at['gateway'] != 16 * len(GATEWAY_FIELDS) * 4:
        raise SystemExit(f'gateway_slots is {nxt - at["gateway"]} bytes, not 16 slots of {len(GATEWAY_FIELDS)} words: update GATEWAY_FIELDS')
    trace.thread_variable(run)
    flags = [*session.emulator_arguments(run, run / 'profile.json'), '--timer-interval', str(trace.TIMER_INTERVAL_US)]
    env_before = _os.environ.get('MYEMU_IRQ_CHECK')
    _os.environ['MYEMU_IRQ_CHECK'] = '1'
    started = time.monotonic()
    try:
        with MyOS.launch(run / 'firmware_linked.mbin', disk=run / 'disk.img', myemu_path=MYEMU, extra_args=flags) as os:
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
            window = trace.node(before, role='window', name='Editor')
            time.sleep(0.5)
            mark0 = len(os._log)
            os._request('trace.start', {'all': True, 'interrupts': True, 'limit': 3_000_000})
            os._request('input.key.type', {'text': 'x'})
            # The guest stands still from here until the next request: the reply is taken, the Editor runs on.
            mem = Memory(os)
            first = read_editor(mem, at, editor_slot_hint)
            follower = trace.Follower(os, programs)
            follower.read()
            deadline = time.monotonic() + 60
            while not follower.settled() and time.monotonic() < deadline:
                os._request('screen.next_frame', {}, timeout=30)
                follower.read()
            if not follower.settled():
                print('warning: the Editor had not gone idle, or the screen had not shown its last request', file=sys.stderr)
            os._request('trace.stop', {})
            os._request('trace.write', {'path': str(run / 'trace.json')}, timeout=120)
            last = read_editor(mem, at, editor_slot_hint)
            shown = os.snapshot()
            title = {'before': window.text, 'after': trace.node(shown, role='window', name='Editor').text}
            if not title['after'].startswith('*'):
                raise SystemExit(f'the Editor never marked its title: {title}')
            time.sleep(0.5)
            log = list(os._log)
    finally:
        if env_before is None:
            _os.environ.pop('MYEMU_IRQ_CHECK', None)
        else:
            _os.environ['MYEMU_IRQ_CHECK'] = env_before
    meta = {'title': title, 'window': {'id': window.id}, 'seconds': round(time.monotonic() - started), 'reads': mem.requests,
            'date': datetime.datetime.now().astimezone().isoformat(timespec='seconds'), 'mark': mark0, 'log': log,
            'first': first, 'last': last}
    (run / 'meta.json').write_text(json.dumps(meta), encoding='utf-8')
    return meta


IRQ_CHECK = re.compile(r'\[irq-check\] cause=(0x[0-9a-f]+) sp=(0x[0-9a-f]+) pushed_sr=(0x[0-9a-f]+) popped_sr=(0x[0-9a-f]+): (.*)')


def irq_checks(lines):
    out = []
    for line in lines:
        m = IRQ_CHECK.search(line)
        if not m:
            continue
        regs = {}
        for d in m.group(5).split(', '):
            dm = re.match(r'(r\d|pc|bp|lr) (0x[0-9a-f]+)->(0x[0-9a-f]+)', d)
            if dm:
                regs[dm.group(1)] = [int(dm.group(2), 16), int(dm.group(3), 16)]
        out.append({'cause': int(m.group(1), 16), 'sp': int(m.group(2), 16), 'sr': int(m.group(3), 16), 'popped_sr': int(m.group(4), 16), 'regs': regs})
    return out


def analyse(raw, meta, programs, films):
    """This run against films.json: the Editor made the same syscalls, and the REQUEST, the REPLY and the WAIT made
    the same calls; and the registers each of the Editor's syscalls saved and got back, from the irq-check lines.

    Other seats may run in the stretch too (the Terminal sometimes wakes for its own requests), so everything is
    taken for the Editor's seat only. The irq-check lines come one per iret that changed a register: a syscall's, or
    the iret of a wait parked before the trace began. Each thread is stopped by one interrupt at a time and goes on
    only from it, so in the trace a thread's irq and its iret alternate: pairing them thread by thread gives the
    syscall each line belongs to."""
    import record_films  # noqa: E402
    rec, events = record_films.record(raw, {'typed': 'x', 'title': meta['title'], 'window': meta['window']}, programs)
    editor = next(int(t) for t, label in rec['threads'].items() if label == 'editor')
    users = {int(t) for t, label in rec['threads'].items() if not label.startswith(('kernel', 'none'))}
    mine = [x for x in rec['irqs'] if 'syscall' in x and x['thread'] == editor]
    theirs = [x for x in films['irqs'] if 'syscall' in x and x['thread'] == editor]
    if [(x['syscall'], x.get('service')) for x in mine] != [(x['syscall'], x.get('service')) for x in theirs]:
        raise SystemExit(f'the Editor made other syscalls than in films.json: {[(x["syscall"], x.get("service")) for x in mine]}: run again')
    a = [x for x in rec['request']['interrupts'] if x['thread'] == editor]
    b = [x for x in films['request']['interrupts'] if x['thread'] == editor]
    # the REQUEST and the REPLY that found nothing, call for call; the WAIT_NOTIFICATION up to where the Editor's
    # thread is blocked (which thread the scheduler then picks depends on who else woke in this run)
    def own(x):
        if x.get('syscall') != 'WAIT_NOTIFICATION':
            return x['calls']
        upto = next(c for c in x['calls'] if c[0] == 'thread.block_notification')   # the calls that enclose the
        return [[c[0], c[1], c[2], min(c[3], upto[3])] for c in x['calls'] if c[2] <= upto[2]]   # rest end later
    for k in range(3):
        if own(a[k]) != own(b[k]) or a[k].get('syscall') != b[k].get('syscall') or a[k].get('service') != b[k].get('service'):
            raise SystemExit(f'the {k + 1}th syscall of the request made other calls than films.json\'s: run again')
    # each user thread's irets in order, each with the irq it returns from. A frame parked before the trace began
    # has no iret event in the trace; its thread's first switch-in marks it (None), as nothing else irets in between.
    start_i = raw['started']['retired']
    pending, irets, began = {}, [], set()
    for e in raw['events']:
        t = e['thread']
        if e['kind'] == 'irq':
            pending[t] = e
            began.add(t)
        elif e['kind'] == 'switch' and t in users and t not in began:
            began.add(t)
            if t not in pending:
                irets.append((t, None))
        elif e['kind'] == 'iret' and t in users and t in pending:
            irets.append((t, pending.pop(t)))
    lines = [c for c in irq_checks(meta['log'][meta['mark']:]) if c['cause'] & 16]
    changed = [(t, x) for t, x in irets if x is None or 'syscall' in x]
    if len(changed) != len(lines):
        raise SystemExit(f'{len(lines)} irq-check lines for {len(changed)} syscall irets: the log and the trace disagree')
    by_irq = {}
    for (t, x), c in zip(changed, lines):
        r1 = c['regs'].get('r1', [None])[0]
        if (x is None and r1 != 11) or (x is not None and r1 != x['syscall']):
            raise SystemExit(f'an irq-check line says r1 was {r1}, its iret was {x and x["syscall"]}: the log and the trace disagree')
        if x is not None:
            by_irq[x['retired'] - start_i] = c
    paired = []
    for x, y in zip(mine, theirs):
        c = by_irq.get(x['at'])
        row = {'syscall': y['syscall'], 'service': y.get('service'), 'at': y['at'], 'mine': x['at'], 'sp': None}
        if c:
            row.update({'sp': c['sp'], 'sr': c['sr'], 'popped_sr': c['popped_sr'], 'regs': c['regs']})
        paired.append(row)
    # the raw trace's own words for each of the Editor's syscalls: r1 and r5 as the trap saw them
    traps = [{'i': e['retired'] - start_i, 'r1': e['syscall'], 'r5': e['arg']} for e in raw['events'] if e['kind'] == 'irq' and 'syscall' in e and e['thread'] == editor]
    requests = [{'i': e['retired'] - start_i, 'method': e['method']} for e in raw['events'] if e['kind'] == 'request']
    others = sorted({rec['threads'][str(x['thread'])] for x in rec['irqs'] if 'syscall' in x and x['thread'] != editor})
    return {'syscalls': paired, 'traps': traps, 'requests': requests, 'shift': mine[1]['at'] - theirs[1]['at'],
            'tick_same': rec['tick']['at'] == films['tick']['at'], 'events': len(events), 'others': others,
            'vectors': sorted({e['pc'] for e in raw['events'] if e['kind'] == 'irq'})}


# ---- the exercises ----

def exercises(work):
    """sc.py as the reader runs it, five times; MyProfiler's trace and the counting snippet the page shows."""
    import sc  # noqa: E402
    runs = []
    for number, address in SC_RUNS:
        seen = sc.run(number, address)
        seen['report'] = sc.report(seen)
        print('sc', number, hex(address) if address is not None else '', seen['terminal'][1:2])
        runs.append(seen)
    env = dict(_os.environ, TMPDIR=str(work))
    out = subprocess.run([sys.executable, str(ROOT / 'tools' / 'MyProfiler' / 'myprofiler.py'), 'trace', '--out', TRACE_OUT],
                         cwd=ROOT, env=env, check=True, capture_output=True, text=True).stdout.splitlines()
    snippet = count_snippet()
    costs = subprocess.run([sys.executable, '-'], input=snippet, cwd=ROOT, check=True, capture_output=True, text=True).stdout.splitlines()
    seats = json.loads(Path(TRACE_OUT).read_text(encoding='utf-8')).get('threads', {})   # the trace's own name for each seat
    Path(TRACE_OUT).unlink(missing_ok=True)
    shutil.rmtree(Path(TRACE_OUT).with_name(Path(TRACE_OUT).stem + '.frames'), ignore_errors=True)
    # what the page shows of the sequence: from the title's hook to the end of the REQUEST
    wt = next(k for k, line in enumerate(out) if 'elements.Window_title' in line)
    rq = next(k for k in range(wt, len(out)) if 'OS_CALL REQUEST' in out[k])
    end = next(k for k in range(rq, len(out)) if 'scheduler.resume_after_interrupt' in out[k])
    return {'sc': runs, 'trace_head': out[0], 'trace_lines': out[wt:end + 1], 'trace_total': len(out) - 1, 'snippet': snippet, 'costs': costs, 'seats': seats}


def count_snippet():
    return f'''import json
events = json.load(open('{TRACE_OUT}'))['events']
entered = {{}}
for e in events:
    if e['ev'] == 'irq' and e.get('trap') == 'syscall':
        entered[e['thread']] = e
    elif e['ev'] == 'iret' and e['thread'] in entered:
        s = entered.pop(e['thread'])
        name = ' '.join(x for x in (s['syscall'], s.get('service')) if x)
        print(f"t{{s['thread']}} {{name}}: {{e['instr'] - s['instr']:,}}")
'''


def from_films():
    films = json.loads((WHOLE / 'data' / 'films.json').read_text(encoding='utf-8'))
    req = films['request']
    notify = next((c for c in req['served'] if c[0] == 'scheduler.notify_pid'), None)
    woke = next((c for c in req['served'] if c[0] == 'thread.notify' and notify and c[2] >= notify[2]), None)
    return films, {
        'date': films['date'], 'sources': films['sources'], 'title_text': films['title_text'], 'end': films['end'], 'bands': films['bands'],
        'threads': films['threads'], 'irqs': films['irqs'],
        'request': {'at': req['at'], 'app': req['app'], 'stack': req['stack'],
                    'interrupts': [{k: x.get(k) for k in ('at', 'end', 'syscall', 'service', 'cause', 'switch', 'calls')} for x in req['interrupts'][:5]]},
        'tick': {k: films['tick'][k] for k in ('at', 'from', 'to', 'switch', 'iret')},
        'woken': {'notify_pid': [req['at'] + notify[2], req['at'] + notify[3]] if notify else None,
                  'thread_notify': [req['at'] + woke[2], req['at'] + woke[3]] if woke else None},
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--build', type=Path, default=ROOT / 'build')
    ap.add_argument('--keep', type=Path, help='keep the raw run (trace.json, meta.json, exercises.json) here')
    ap.add_argument('--raw', type=Path, help='only re-read a run kept with --keep')
    args = ap.parse_args()
    repos = pins()
    c = facts(repos)
    films, F = from_films()
    SANDBOX.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='run-', dir=SANDBOX) as tmp:
        if args.raw:
            run = args.raw
            programs = trace.load_programs(args.build)
            build = trace.build_info(args.build, programs)
            ex = json.loads((run / 'exercises.json').read_text(encoding='utf-8'))
        else:
            run = trace.copy_build(args.build, Path(tmp) / 'scene')
            programs = trace.load_programs(run)
            build = trace.build_info(run, programs)
            drive(run, programs)
            ex = exercises(Path(tmp))
            (run / 'exercises.json').write_text(json.dumps(ex), encoding='utf-8')
            if args.keep:
                args.keep.mkdir(parents=True, exist_ok=True)
                for name in ('trace.json', 'meta.json', 'exercises.json'):
                    shutil.copyfile(run / name, args.keep / name)
        meta = json.loads((run / 'meta.json').read_text(encoding='utf-8'))
        raw = json.loads((run / 'trace.json').read_text(encoding='utf-8'))
        seen = analyse(raw, meta, programs, films)
    # the Editor's code: the stubs as words, the return address of the call to os_call, the frames
    editor = ROOT / 'build' / 'user' / 'editor.mbin' if not args.raw else args.build / 'user' / 'editor.mbin'
    esyms = symbol_map(editor)
    stubs = {name: {'at': esyms[name], 'words': image_words(editor, esyms[name], 4)} for name in ('os_call', 'sys_wait_notification')}
    call_at = esyms['myos_service_call']
    body = image_words(editor, call_at, 64)
    sext26 = lambda x: x - (1 << 26) if x & (1 << 25) else x  # noqa: E731  CALL jumps to its own address plus this
    call = next(call_at + 4 * k for k, w in enumerate(body) if w >> 26 == c['opcodes']['CALL'] and call_at + 4 * k + sext26(w & 0x3FFFFFF) == esyms['os_call'])
    frames = frame_sizes(ROOT / 'build' / 'user' / 'obj' / 'editor')
    req = next(s for s in seen['syscalls'] if s.get('service') == 'REQUEST')
    wait = next(s for s in seen['syscalls'] if s['syscall'] == 'WAIT_NOTIFICATION')
    d = derive(req['sp'], wait['sp'], frames)
    first, last = meta['first'], meta['last']
    entry = symbol_map(ROOT / 'build' / 'kernel_linked.mbin' if not args.raw else args.build / 'kernel_linked.mbin')['irq_dispatch_entry']
    vectors = set(seen['vectors'])
    if vectors != {entry}:
        raise SystemExit(f'the interrupts vectored to {sorted(map(hex, vectors))}, not irq_dispatch.entry {entry:#x}')
    # The memory read confirms the frames the derivation used. Where key.type let the guest stop depends on the host's
    # clock (the end of a 100,000-instruction budget, or earlier), so the last frame on the Editor's kernel stack then is
    # whichever syscall it made last: any OS_CALL from service_value keeps value at bp - 12 (r7) and service_value's
    # Result just above its own frame (r4); a WAIT_NOTIFICATION from wait_for keeps notification at bp - 8 (r6), which
    # is also the SP the trap saved. The frame parked at the end is always the last WAIT_NOTIFICATION.
    page = bytes.fromhex(first['stack_page'])
    word = lambda va: int.from_bytes(page[(va & 0xFFF):(va & 0xFFF) + 4], 'big')  # noqa: E731
    sv_hidden = 8 + 4 + frames['service_value']['size'] - frames['service_value']['locals']['__mlg_case_target_0']
    def frame_checks(fr, tcb):
        if fr['PC'] == stubs['os_call']['at'] + 8:
            return {'os_call r7 = bp - 12': fr['r7'] == fr['bp'] - frames['call']['locals']['value'],
                    'os_call r4 = bp + 12': fr['r4'] == fr['bp'] + sv_hidden, 'os_call lr': fr['lr'] == call + 4, 'r0 = 0': fr['r0'] == 0}
        if fr['PC'] == stubs['sys_wait_notification']['at'] + 8:
            return {'wait r6 = bp - 8': fr['r6'] == fr['bp'] - frames['wait_for']['locals']['notification'],
                    'wait r6 = saved SP': tcb['saved_user_sp'] == fr['r6'], 'r0 = 0': fr['r0'] == 0}
        return {'a syscall frame': False}
    f1, f2 = dict(zip(FRAME, first['frame'])), dict(zip(FRAME, last['frame']))
    checks = {**{f'first: {k}': v for k, v in frame_checks(f1, first['tcb']).items()},
              **{f'last: {k}': v for k, v in frame_checks(f2, last['tcb']).items()},
              'last: parked in WAIT_NOTIFICATION': f2['PC'] == stubs['sys_wait_notification']['at'] + 8 and last['tcb']['state'] == 2,
              # what the first WAIT_NOTIFICATION left in the Editor's thread: nothing switched it out since
              'first: saved SP is the wait\'s': first['tcb']['saved_user_sp'] == wait['sp'],
              # still parked in it (Blocked), or woken from it with REPLY (its wait stays in the row, the state does not)
              'first: waited for REPLY in a syscall': first['tcb']['wait_mask'] == 2 and first['tcb']['wait_syscall'] == 1
                  and (first['tcb']['state'] == 2 or first['tcb']['wake_result'] == 2),
              'first: frame where the trap put it': first['tcb']['saved_kernel_sp'] == first['frame_at'],
              'the REPLY after the wait ran at the REQUEST\'s SP': seen['syscalls'][4]['sp'] == req['sp'] and seen['syscalls'][4]['service'] == 'REPLY'}
    if not all(checks.values()):
        raise SystemExit(f'the memory does not confirm the frames: {checks}')
    # request()'s m still says where the Request was, if nothing ran over it before the guest stopped
    checks['first: request()\'s m still points at the Request (optional)'] = word(d['m']) == d['request']
    # the title the Request names: the Editor's Text<48> in its state, 18 bytes and its length after them
    title = F['title_text']['after'].encode()
    at_title = page.find(title + b'\0')
    if at_title < 0:
        raise SystemExit('the title is not in the Editor\'s stack page')
    title_va = 0x7FFFF000 + at_title
    gw = bytes.fromhex(first['gateway']['s0_bytes'])
    if not gw.startswith(title):
        raise SystemExit(f'the gateway\'s copy is {gw[:32]!r}, not the title')
    last_frame = dict(zip(FRAME, last['frame']))
    out = {
        'title': 'システムコール：読むコードと、追う syscall',
        'sources': sources(repos, '', EMU, KER, OS_, SDK, STD),
        'code': cut(EXCERPTS, repos),
        'facts': c,
        'films': F,
        'recorded': {'date': meta['date'], 'sources': build['sources'], 'seconds': meta['seconds'], 'reads': meta['reads'], 'title': meta['title'],
                     'events': seen['events'], 'shift': seen['shift'], 'tick_same': seen['tick_same'], 'requests': seen['requests'], 'others': seen['others']},
        'syscalls': seen['syscalls'], 'traps': seen['traps'],
        'editor': {'stubs': stubs, 'call_ret': call + 4, 'myos_service_call': call_at, 'frames': frames, 'derived': d, 'checks': checks,
                   'title_va': title_va, 'title_len_word': word(title_va + 48), 'pdbr': first['pdbr'], 'pde': first['pde'], 'pte': first['pte']},
        'kernel': {'entry': entry, 'kstack_top': first['kstack_top'], 'frame_at': first['frame_at'],
                   'kstack': [first['tcb']['kstack_base'], first['tcb']['kstack_bytes']]},
        'first': {'tcb': first['tcb'], 'frame': first['frame'], 'gateway': {k: v for k, v in first['gateway'].items() if k != 's0_bytes'},
                  # when the guest stopped while the Editor still waited for the reply: the frame as it was parked
                  'parked': first['tcb']['state'] == 2 and f1['PC'] == stubs['sys_wait_notification']['at'] + 8 and f1['r5'] == 2,
                  'gateway_s0': gw[:len(title) + 1].hex(), 'gateway_slot': first['gateway_slot'], 'stopped_at': seen['requests'][1]['i'] if len(seen['requests']) > 1 else None},
        'last': {'tcb': last['tcb'], 'frame': last['frame'], 'frame_named': last_frame},
        'exercise': ex,
    }
    OUT.mkdir(exist_ok=True)
    (OUT / 'chapter.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f"wrote {OUT / 'chapter.json'} ({(OUT / 'chapter.json').stat().st_size:,} bytes): {len(out['code'])} excerpts; "
          f"REQUEST at {req['at']:,} (this run {req['mine']:,}), SP {req['sp']:#x}, r6 {d['request']:#x}, r7 {d['value']:#x}")


if __name__ == '__main__':
    main()
