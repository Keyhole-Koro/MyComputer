"""Records what the chapter 「割り込みとスレッド」 shows: the code it reads and the run it follows.

The code is cut from the commits the root pins (git show, not the working tree), by what the lines say rather than
by line numbers, so the excerpts follow the code when it moves: a function from its signature to its closing brace,
an assembly label to the next label, or the lines from one marker to another. Each excerpt keeps its line numbers
and a link to the file on GitHub at that commit. A marker that no longer matches stops the recorder.

The run is the whole map's (docs/atlas/pages/whole/data/films.json, record_films.py): x typed into the Editor with
every call, interrupt and switch logged. The chapter takes the timer interrupt that gave the CPU back to the Editor,
who had the CPU over the run, the seats, and when the Editor was woken. The facts are the whole map's, read from
the same commits (docs/atlas/pages/whole/data/whole.json), with the timer's instruction floor read here.

    python3 docs/atlas/pages/learn-interrupts/record.py
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / 'data'
WHOLE = HERE.parent / 'whole' / 'data'
sys.path.insert(0, str(HERE.parent / '_course'))
from excerpts import cut, pins, show, sources  # noqa: E402

# id: (repository, file, [pieces], language); the pieces are _course/excerpts.py's.
EXCERPTS = {
    'emu.timer': ('runtime/MyEmulator', 'src/machine/timer.rs', [('fn', 'pub fn service(&mut self, instrs_retired: u64, cpu_idle: bool) -> bool')], 'rust'),
    'emu.floor': ('runtime/MyEmulator', 'src/machine/timer.rs', [('lines', 'const MIN_INSTRS_PER_TICK', 'const MIN_INSTRS_PER_TICK')], 'rust'),
    'emu.irq': ('runtime/MyEmulator', 'src/machine/interrupts.rs', [
        ('lines', 'pub(super) fn try_dispatch_irq', 'let vector = self.bus_read_physical(IRQ_VECTOR_ADDR);'),
        ('lines', 'let was_user = self.is_user_mode();', '};'),
        ('lines', 'let frame_sp = frame_top', '.checked_sub(8)'),
        ('lines', 'self.write_prepared_word(pc_addr, self.cpu.program_counter);', 'self.cpu.program_counter = vector;')], 'rust'),
    'emu.iret': ('runtime/MyEmulator', 'src/machine/cpu_exec.rs', [('lines', 'Opcode::Iret => {', 'self.restore_status_register(sr);')], 'rust'),
    'emu.pop': ('runtime/MyEmulator', 'src/machine/stack.rs', [('fn', 'pub(super) fn pop_interrupt_frame')], 'rust'),
    'k.set_handler': ('system/MyKernel', 'src/arch/irq.unsafe.mln', [('fn', 'export void set_handler()')], 'mln'),
    'k.vector': ('system/MyKernel', 'src/arch/interrupt.masm', [('label', 'hw_irq_vector_target')], 'masm'),
    'k.entry': ('system/MyKernel', 'src/kernel/irq_dispatch.unsafe.mln', [('fn', 'export void entry()')], 'mln'),
    'k.trampoline': ('system/MyKernel', 'src/arch/irq_trampoline.masm', [('label', 'irq_trampoline')], 'masm'),
    'k.resume': ('system/MyKernel', 'src/arch/irq_trampoline.masm', [('label', 'irq_resume')], 'masm'),
    'k.complete': ('system/MyKernel', 'src/arch/irq_frame.unsafe.mln', [('fn', 'export i32 complete(i32 sp)')], 'mln'),
    'k.dispatch': ('system/MyKernel', 'src/kernel/irq_dispatch.unsafe.mln', [
        ('lines', 'export void dispatch(i32 sp) {', 'mem.write_word(IRQ_CAUSE_ADDR, cause);'),
        ('lines', 'if (cause & IRQ_CAUSE_SYSCALL) {', 'irq_resume(sp);', 1)], 'mln'),
    'k.state': ('system/MyKernel', 'src/kernel/thread.unsafe.mln', [('lines', 'export enum ThreadState {', '}')], 'mln'),
    'k.runnable': ('system/MyKernel', 'src/kernel/thread.unsafe.mln', [('fn', 'export bool runnable(i32 slot)')], 'mln'),
    'k.notify': ('system/MyKernel', 'src/kernel/thread.unsafe.mln', [('fn', 'export void notify(i32 slot, i32 mask)')], 'mln'),
    'k.switch_out': ('system/MyKernel', 'src/kernel/thread.unsafe.mln', [('fn', 'export void switch_out(i32 slot, i32 kernel_sp, i32 user_sp)')], 'mln'),
    'k.wait_in_wfi': ('system/MyKernel', 'src/kernel/scheduler.unsafe.mln', [('fn', 'void wait_in_wfi(i32 slot)')], 'mln'),
    'k.tick': ('system/MyKernel', 'src/kernel/scheduler.unsafe.mln', [('fn', 'export i32 tick(i32 sp)')], 'mln'),
    'k.charge_elapsed': ('system/MyKernel', 'src/kernel/scheduler.unsafe.mln', [('fn', 'export void charge_elapsed()')], 'mln'),
    'k.resched_head': ('system/MyKernel', 'src/kernel/scheduler.unsafe.mln', [('lines', 'export i32 reschedule(i32 sp) {', 'Option<i32> next = find_next_runnable(start, count);')], 'mln'),
    'k.switch_in': ('system/MyKernel', 'src/kernel/scheduler.unsafe.mln', [('lines', 'Option<i32> next = find_next_runnable(start, count);', 'thread.saved_kernel_sp(slot);', 1)], 'mln'),
    'k.find': ('system/MyKernel', 'src/kernel/scheduler.unsafe.mln', [('fn', 'Option<i32> find_next_runnable(i32 start, i32 count)')], 'mln'),
}
def main():
    repos = pins()
    films = json.loads((WHOLE / 'films.json').read_text(encoding='utf-8'))
    whole = json.loads((WHOLE / 'whole.json').read_text(encoding='utf-8'))
    facts = whole['facts']
    timer = show(repos, 'runtime/MyEmulator', 'src/machine/timer.rs')
    floor = re.search(r'const MIN_INSTRS_PER_TICK: u64 = ([\d_]+);', timer)
    req = films['request']
    notify = next((c for c in req['served'] if c[0] == 'scheduler.notify_pid'), None)
    # the notify inside notify_pid: the one that made the Editor runnable (the earlier ones are REQUEST_SPACE's)
    woke = next((c for c in req['served'] if c[0] == 'thread.notify' and notify and c[2] >= notify[2]), None)
    out = {
        'title': '割り込みとスレッド：読むコードと、追う 1 回',
        'sources': sources(repos, '', 'system/MyKernel', 'runtime/MyEmulator'),
        'code': cut(EXCERPTS, repos),
        'run': {k: films[k] for k in ('end', 'bands', 'irqs', 'swaps', 'threads', 'seats', 'date', 'sources', 'typed', 'title_text')},
        'tick': films['tick'],
        'woken': {'notify_pid': [req['at'] + notify[2], req['at'] + notify[3]] if notify else None,
                  'thread_notify': [req['at'] + woke[2], req['at'] + woke[3]] if woke else None},
        'facts': {k: facts.get(k) for k in ('kernel.frame', 'kernel.irq_vector', 'kernel.irq_cause', 'kernel.timer_addr', 'kernel.pdbr_addr',
                                            'kernel.ksp_addr', 'kernel.clock_shift', 'emu.timer_period_us')},
        'floor': int(floor.group(1).replace('_', '')) if floor else None,
        'entry_addr': (whole.get('kernel_symbols') or {}).get('irq_dispatch_entry'),
    }
    OUT.mkdir(exist_ok=True)
    (OUT / 'chapter.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f"wrote {OUT / 'chapter.json'}: {len(out['code'])} excerpts, tick at {out['tick']['at']:,}")


if __name__ == '__main__':
    main()
