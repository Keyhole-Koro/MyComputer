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
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / 'data'
WHOLE = HERE.parent / 'whole' / 'data'

# id: (repository, file, [pieces], language). A piece is ('fn', signature) to the matching brace, ('label', name)
# to the next label, or ('lines', first marker, last marker[, lines after]).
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
LABEL = re.compile(r'^[A-Za-z_]\w*:\s*(;.*)?$')


def git(repo, *args):
    return subprocess.run(['git', '-C', str(repo), *args], check=True, capture_output=True, text=True).stdout


def github(url):
    m = re.search(r'github\.com[:/]([^/]+)/([^/.]+?)(?:\.git)?$', url.strip())
    return f'https://github.com/{m.group(1)}/{m.group(2)}' if m else None


def pins():
    """Each repository the excerpts come from: the commit the root pins and its address on GitHub."""
    head = git(ROOT, 'rev-parse', 'HEAD').strip()
    out = {'': (head, github(git(ROOT, 'remote', 'get-url', 'origin')))}
    for line in git(ROOT, 'ls-tree', '-r', head).splitlines():
        meta, path = line.split('\t', 1)
        _mode, kind, sha = meta.split()
        if kind == 'commit':
            try:
                url = github(git(ROOT / path, 'remote', 'get-url', 'origin'))
            except subprocess.CalledProcessError:
                url = None
            out[path] = (sha, url)
    return out


def find(lines, marker, start=0, where=''):
    for n in range(start, len(lines)):
        if marker in lines[n]:
            return n
    sys.exit(f'{where}: no line says {marker!r} (the code moved; update EXCERPTS)')


def piece(lines, spec, where):
    kind = spec[0]
    if kind == 'fn':
        a = find(lines, spec[1], 0, where)
        depth, seen = 0, False
        for b in range(a, len(lines)):
            depth += lines[b].count('{') - lines[b].count('}')
            seen = seen or '{' in lines[b]
            if seen and depth <= 0:
                return a, b
        sys.exit(f'{where}: {spec[1]!r} never closes')
    if kind == 'label':
        a = find(lines, f'{spec[1]}:', 0, where)
        b = a + 1
        while b < len(lines) and not LABEL.match(lines[b]):
            b += 1
        b -= 1
        while b > a and not lines[b].strip():
            b -= 1
        return a, b
    a = find(lines, spec[1], 0, where)
    b = find(lines, spec[2], a + (0 if spec[1] == spec[2] else 1), where)
    return a, b + (spec[3] if len(spec) > 3 else 0)


def excerpts(repos):
    out = {}
    for key, (repo, path, specs, lang) in EXCERPTS.items():
        sha, url = repos[repo]
        text = git(ROOT / repo, 'show', f'{sha}:{path}')
        lines = text.split('\n')
        pieces = []
        for spec in specs:
            a, b = piece(lines, spec, f'{repo}/{path}')
            pieces.append({'start': a + 1, 'lines': lines[a:b + 1]})
        first, last = pieces[0]['start'], pieces[-1]['start'] + len(pieces[-1]['lines']) - 1
        out[key] = {'repo': repo, 'path': path, 'lang': lang, 'pieces': pieces, 'sha': sha[:7],
                    'url': f'{url}/blob/{sha}/{path}#L{first}-L{last}' if url else None}
    return out


def main():
    repos = pins()
    films = json.loads((WHOLE / 'films.json').read_text(encoding='utf-8'))
    whole = json.loads((WHOLE / 'whole.json').read_text(encoding='utf-8'))
    facts = whole['facts']
    timer = git(ROOT / 'runtime/MyEmulator', 'show', f"{repos['runtime/MyEmulator'][0]}:src/machine/timer.rs")
    floor = re.search(r'const MIN_INSTRS_PER_TICK: u64 = ([\d_]+);', timer)
    req = films['request']
    notify = next((c for c in req['served'] if c[0] == 'scheduler.notify_pid'), None)
    # the notify inside notify_pid: the one that made the Editor runnable (the earlier ones are REQUEST_SPACE's)
    woke = next((c for c in req['served'] if c[0] == 'thread.notify' and notify and c[2] >= notify[2]), None)
    out = {
        'title': '割り込みとスレッド：読むコードと、追う 1 回',
        'sources': {k or 'MyComputer': v[0][:7] for k, v in repos.items() if k in ('', 'system/MyKernel', 'runtime/MyEmulator')},
        'code': excerpts(repos),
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
