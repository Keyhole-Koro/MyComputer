"""Records what the glyphs page shows: how MyOS puts a letter on the screen, from the built system.

data/font.json: font_sans as system/MyOS/src/ui/font_sans.mln holds it (tools/gen_font.py rasterized it from Noto
Sans): each face's size, line height and ascent; each glyph's advance, offsets, box and where its coverage bytes
start; the coverage bytes themselves (base64); where those tables sit in build/kernel_linked.mbin and how many bytes
they and font_sans's code take there; and the DMA2D registers and command graphics.unsafe.mln writes to draw one.

data/cost.json: the built system run in the emulator, SAMPLE typed into the Editor one key at a time, with a trace
of every call into the functions that draw a glyph and a profile of every instruction the CPU ran meanwhile (two
profiles, before and after, and their difference): what each graphics.draw_glyph call cost and in which function,
without the interrupts inside it, and the source lines of those functions with the instructions each line took,
read from the profile's counts per address and the kernel's line table (build/kernel_linked.mbin.lines).

data/screen.png and data/screen.json: the top of the Editor's window afterwards, at the display's own pixels (the
title, the menu and the typed line), and where each piece of text in it starts, found by drawing it from font.json
with the DMA2D's blend (runtime/MyEmulator src/machine/dma2d.rs) and comparing pixel by pixel.

The guest runs only while a control request is served: each key runs to the frame that shows it, and
`screen.next_frame` runs it on until the Editor shows the whole line. One emulator, about 40 seconds;
--keep keeps the raw run and --reuse writes data/ from it again without running anything.
"""
from __future__ import annotations

import argparse
import base64
import bisect
import datetime
import importlib.util
import json
import re
import shutil
import sys
import tempfile
import time
from pathlib import Path

sys.dont_write_bytecode = True   # no __pycache__ beside the pages
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
from myprofiler import pictures, session, trace  # noqa: E402

FONT = ROOT / 'system' / 'MyOS' / 'src' / 'ui' / 'font_sans.mln'
GRAPHICS = ROOT / 'system' / 'MyOS' / 'src' / 'ui' / 'graphics.unsafe.mln'
GEN_FONT = ROOT / 'tools' / 'gen_font.py'
SAMPLE = 'MyOS draws each glyph with one DMA2D command.'
TIMER_INTERVAL_US = 1000

# The functions a glyph goes through, and those around them whose calls tell where a glyph was drawn from.
WATCH = [
    'graphics.draw_label', 'graphics.draw_label_centered', 'graphics.text_width', 'graphics.text_width_n',
    'graphics.draw_glyph', 'font_sans.face_for', 'font_sans.width', 'font_sans.height', 'font_sans.data',
    'font_sans.bearing_x', 'font_sans.bearing_y', 'font_sans.advance', 'font_sans.glyph_index',
    'font_sans.line_height', 'graphics.mask_blit', 'graphics.clip_rect', 'graphics.dma_dest',
    'display_config.width', 'graphics.dma_src', 'graphics.dma_color', 'graphics.dma_run',
]
# What one glyph runs, in the order the page lists it (draw_glyph's callees, then theirs).
GLYPH_PATH = [
    'graphics.draw_glyph', 'font_sans.face_for', 'font_sans.width', 'font_sans.height', 'font_sans.data',
    'font_sans.bearing_x', 'font_sans.bearing_y', 'font_sans.advance', 'font_sans.glyph_index',
    'graphics.mask_blit', 'graphics.clip_rect', 'graphics.dma_dest', 'display_config.width', 'graphics.dma_src',
    'graphics.dma_color', 'graphics.dma_run', 'mem.read_word',
]


def pages_record():
    """docs/atlas/pages/record.py, for its kernel_image."""
    spec = importlib.util.spec_from_file_location('atlas_pages_record', HERE.parent / 'record.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# --- the font, as the source holds it -----------------------------------------------------------------------

def parse_font(path=FONT, gen=GEN_FONT):
    text = path.read_text(encoding='utf-8')

    def ints(name):
        m = re.search(rf'i32 {name}\[(\d+)\] = \{{([^}}]*)\}};', text)
        values = [int(v) for v in m.group(2).split(',')]
        assert len(values) == int(m.group(1)), name
        return values

    m = re.search(r'char g_data\[(\d+)\] = \{(.*?)\};', text, re.S)
    coverage = bytes(int(v, 16) for v in re.findall(r'0x([0-9A-Fa-f]{2})', m.group(2)))
    assert len(coverage) == int(m.group(1))
    count = int(re.search(r'i32 GLYPH_COUNT = (\d+);', text).group(1))
    names = dict(re.findall(r'(\d+)=(\w+)', re.search(r'// Faces: (.*)', text).group(1)))
    source = re.search(r'// Source font: (.*)', text).group(1).strip()
    # Pixel size and weight of each face, as tools/gen_font.py asks FreeType for them.
    gen_text = gen.read_text(encoding='utf-8')
    sans = gen_text[gen_text.index('SANS = Variant('):gen_text.index('MONO = Variant(')]
    specs = {n: (int(w), int(s)) for n, w, s in re.findall(r'FaceSpec\("(\w+)", (\d+), (\d+)\)', sans)}
    line_h, ascent, base = ints('face_line_h'), ints('face_ascent'), ints('face_base')
    tables = {k: ints(f'g_{k}') for k in ('adv', 'bx', 'by', 'w', 'h', 'off')}
    faces = []
    for i in range(len(line_h)):
        name = names[str(i)]
        weight, size = specs[name]
        glyphs = [[tables[k][base[i] + c] for k in ('adv', 'bx', 'by', 'w', 'h', 'off')] for c in range(count)]
        faces.append({'name': name, 'weight': weight, 'px': size, 'line_h': line_h[i], 'ascent': ascent[i],
                      'glyphs': glyphs})
    return {'source_font': source, 'first': 0x20, 'count': count, 'faces': faces, 'coverage': coverage}


def registers(path=GRAPHICS):
    text = path.read_text(encoding='utf-8')
    regs = {name: int(v, 16) for name, v in re.findall(r'i32 (DMA2D_\w+_ADDR) = (0x[0-9A-Fa-f]+);', text)}
    cmd = int(re.search(r'i32 DMA2D_CMD_MASK_A8 = (\d+);', text).group(1))
    vram = int(re.search(r'VRAM_BASE = (0x[0-9A-Fa-f]+);', text).group(1), 16)
    return {'regs': regs, 'mask_a8': cmd, 'vram_base': vram}


def footprint(build):
    """What font_sans takes in kernel_linked.mbin: its tables and its code, by the image's map."""
    image = pages_record().kernel_image(build)
    tables = [[name, size] for name, module, _, size in image['pieces'] if module == 'font_sans']
    code = [[name, size] for f in image['files'] if f['path'].endswith('/font_sans.mln') for name, size in f['functions']]
    symbols = {}
    for line in (build / 'kernel_linked.mbin.map').read_text(encoding='utf-8').splitlines():
        if line.startswith('0x') and '[font_sans:' in line:
            address, _, symbol = line.partition(' ')
            symbols[symbol.split(trace.PRIVATE_MARK)[0]] = int(address, 16)
    size = (build / 'kernel_linked.mbin').stat().st_size
    return {'image': 'kernel_linked.mbin', 'image_bytes': size, 'text': image['text'], 'data': image['data'],
            'tables': sorted(tables, key=lambda x: -x[1]), 'code': sorted(code, key=lambda x: -x[1]),
            'addresses': symbols}


# --- running the system ----------------------------------------------------------------------------------------


def run_system(args, keep):
    """Types SAMPLE into the Editor under a trace and a profile; keeps the raw results in `keep`."""
    from mydomtester import MyOS, expect  # noqa: E402
    with tempfile.TemporaryDirectory(prefix='atlas-glyphs-') as temporary:
        run = trace.copy_build(args.build, Path(temporary))
        programs = trace.load_programs(run)
        kernel = programs['kernel']
        watch = [{'pc': kernel.find(name).pc, 'space': 0} for name in WATCH]
        trace.thread_variable(run)
        flags = [*session.emulator_arguments(run, run / 'profile-exit.json'), '--timer-interval', str(TIMER_INTERVAL_US)]
        started = time.monotonic()
        with MyOS.launch(run / 'firmware_linked.mbin', disk=run / 'disk.img', myemu_path=args.myemu, extra_args=flags) as os:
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
            # The profile counts from boot: what the typing ran is the difference from this one.
            os._request('profile.write', {'path': str(run / 'profile-before.json')}, timeout=120)
            os._request('trace.start', {'watch': watch, 'interrupts': True, 'limit': 3_000_000})
            for ch in SAMPLE:
                os._request('input.key.type', {'text': ch}, timeout=60)
            deadline = time.monotonic() + 120
            while time.monotonic() < deadline:
                os._request('screen.next_frame', {}, timeout=60)
                shown = os.snapshot()
                text = trace.node(shown, test_id='editor-text')
                if text and text.value == SAMPLE:
                    break
            for _ in range(3):   # the frames after the last key, so its paint is all in
                os._request('screen.next_frame', {}, timeout=60)
            os._request('trace.stop', {})
            os._request('profile.write', {'path': str(run / 'profile.json')}, timeout=120)
            written = os._request('trace.write', {'path': str(run / 'trace.json')}, timeout=300)
            dom = os._request('dom.snapshot', {})
            os._request('screen.screenshot', {'path': str(run / 'screen.png')})
        print(f'ran the system in {time.monotonic() - started:.0f} s; {written["events"]} events'
              f'{" (cut short)" if written.get("truncated") else ""}')
        keep.mkdir(parents=True, exist_ok=True)
        for name in ('trace.json', 'profile-before.json', 'profile.json', 'screen.png'):
            shutil.copy2(run / name, keep / name)
        (keep / 'dom.json').write_text(json.dumps(dom), encoding='utf-8')
        (keep / 'run.json').write_text(json.dumps({
            'date': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
            'sources': trace.build_info(run, programs)['sources'], 'events': written['events'],
            'truncated': bool(written.get('truncated')),
        }), encoding='utf-8')


# --- what one glyph costs ------------------------------------------------------------------------------------

def glyph_calls(raw, kernel):
    """Each graphics.draw_glyph call in the trace: its instructions by the watched function they ran in (calls
    the trace does not watch count in their caller), without the interrupts that came meanwhile, and the calls
    it made."""
    names = {kernel.find(name).pc: name for name in WATCH}
    stacks: dict[int, list] = {}
    out = []
    events = raw['events']
    thread = events[0]['thread'] if events else -1
    last = raw['started']['retired']

    def glyph_of(stack):
        for frame in stack:
            if isinstance(frame, dict):
                return frame
        return None

    for e in events:
        n = e['retired'] - last
        last = e['retired']
        stack = stacks.setdefault(thread, [])
        if n and stack:
            g = glyph_of(stack)
            if g is not None:
                top = stack[-1]
                if top == 'irq':
                    g['irq'] += n
                else:
                    name = top['name'] if isinstance(top, dict) else top
                    g['own'][name] = g['own'].get(name, 0) + n
        kind = e['kind']
        if kind == 'switch':
            thread = e['thread']
            continue
        stack = stacks.setdefault(e['thread'], [])
        if kind == 'enter' and e['space'] == 0 and e['pc'] in names:
            name = names[e['pc']]
            if name == 'graphics.draw_glyph' and glyph_of(stack) is None:
                stack.append({'name': name, 'own': {}, 'calls': {}, 'irq': 0})
            else:
                stack.append(name)
                g = glyph_of(stack)
                if g is not None:
                    g['calls'][name] = g['calls'].get(name, 0) + 1
        elif kind == 'exit' and e['space'] == 0 and e['pc'] in names:
            name = names[e['pc']]
            while stack:
                frame = stack.pop()
                if isinstance(frame, dict):
                    out.append(frame)
                    break
                if frame == name:
                    break
        elif kind == 'irq':
            stack.append('irq')
        elif kind == 'iret':
            while stack and stack.pop() != 'irq':
                pass
    return out


def profile_between(before, after):
    """What ran between two profiles: the kernel's counts per address and per function, the first taken away."""
    hits = {}
    for h in before['pc_hits']:
        if h['space'] == 0:
            hits[h['pc']] = hits.get(h['pc'], 0) - h['hits']
    for h in after['pc_hits']:
        if h['space'] == 0:
            hits[h['pc']] = hits.get(h['pc'], 0) + h['hits']
    functions = {}
    for sign, profile in ((-1, before), (1, after)):
        for f in profile['functions']:
            if f['space'] == 0:
                row = functions.setdefault(f['entry'], {'space': 0, 'entry': f['entry'], 'self': 0, 'inclusive': 0, 'calls': 0})
                for k in ('self', 'inclusive', 'calls'):
                    row[k] += sign * f[k]
    return {'pc_hits': [{'space': 0, 'pc': pc, 'hits': n} for pc, n in hits.items() if n],
            'functions': list(functions.values())}


def line_table(build):
    """The kernel's line table: (address, file, line, cost) rows in address order."""
    rows, files = [], {}
    for image in ('firmware_linked.mbin', 'kernel_linked.mbin'):
        for line in (build / f'{image}.lines').read_text(encoding='utf-8').splitlines():
            kind, _, rest = line.partition(' ')
            if kind == 'file':
                index, _, path = rest.partition(' ')
                files[(image, index)] = trace.relative(path)
            elif kind == 'line':
                address, index, number, cost = rest.split(' ')
                rows.append((int(address, 16), files[(image, index)], int(number), cost))
    rows.sort()
    return rows


def source_of(kernel, rows, profile):
    """For each function a glyph runs: its source lines, each with the instructions it took in the run by cost
    kind, and how many times it began (the count at its first address)."""
    hits = {}
    for h in profile['pc_hits']:
        if h['space'] == 0:
            hits[h['pc']] = hits.get(h['pc'], 0) + h['hits']
    calls = {f['entry']: f for f in profile['functions'] if f['space'] == 0}
    starts = [r[0] for r in rows]
    out = []
    for name in GLYPH_PATH:
        f = kernel.find(name)
        end = kernel.starts[kernel.starts.index(f.pc) + 1]
        lines, began = {}, {}
        for pc in range(f.pc, end, 4):
            i = bisect.bisect_right(starts, pc) - 1
            _, path, number, cost = rows[i]
            entry = lines.setdefault(number, {})
            entry[cost] = entry.get(cost, 0) + hits.get(pc, 0)
            began.setdefault(number, hits.get(pc, 0))
        path = f.file
        text = (ROOT / path).read_text(encoding='utf-8').splitlines()
        first, last = min(lines), max(lines)
        # The whole function: from its signature to its closing brace.
        while first > 1 and not re.match(r'\s*(export\s+)?[\w*]+\s+\w+\(', text[first - 1]):
            first -= 1
        depth = 0
        for n in range(first, len(text) + 1):
            depth += text[n - 1].count('{') - text[n - 1].count('}')
            if n >= last and depth <= 0:
                last = n
                break
        out.append({
            'name': name, 'file': path, 'first': first, 'calls': calls.get(f.pc, {}).get('calls', 0),
            'self': calls.get(f.pc, {}).get('self', 0),
            'lines': [[n, text[n - 1], lines.get(n, {}), began.get(n, 0)] for n in range(first, last + 1)],
        })
    return out


# --- the screen ----------------------------------------------------------------------------------------------

def blend(dst, src, a):
    """dma2d.rs blend_pixel, one channel."""
    if a == 0:
        return dst
    if a >= 255:
        return src
    return (dst * (255 - a) + src * a + 127) // 255


def layout(font, face, text):
    """Each glyph of `text` in a face: (x, y, w, h, offset) of its box from the line box's top-left."""
    f = font['faces'][face]
    pen, out = 0, []
    for ch in text:
        adv, bx, by, w, h, off = f['glyphs'][ord(ch) - 0x20]
        if w and h:
            out.append((pen + bx, by, w, h, off))
        pen += adv
    return out, pen


def find_run(picture, font, face, text, near, reach=40):
    """Where `text` was drawn in `picture`, near (x, y): the line box's top-left whose fully covered pixels all
    hold one colour that the fully empty ones do not; then the colour, and how many pixels a drawing with the
    DMA2D's blend gets wrong."""
    cov = font['coverage']
    boxes, advance = layout(font, face, text)
    full, empty = [], []
    for gx, gy, w, h, off in boxes:
        for j in range(h):
            for i in range(w):
                a = cov[off + j * w + i]
                (full if a == 255 else empty if a == 0 else []).append((gx + i, gy + j))
    full = full[::max(1, len(full) // 400)]

    def px(x, y):
        if 0 <= x < picture.width and 0 <= y < picture.height:
            r = picture.rows[y]
            return r[x * 3], r[x * 3 + 1], r[x * 3 + 2]
        return None

    best = None
    for y0 in range(near[1] - reach, near[1] + reach + 1):
        for x0 in range(near[0] - reach, near[0] + reach + 1):
            first = px(x0 + full[0][0], y0 + full[0][1])
            if first is None:
                continue
            if all(px(x0 + x, y0 + y) == first for x, y in full):
                if empty and any(px(x0 + x, y0 + y) == first for x, y in empty[:: max(1, len(empty) // 200)]):
                    continue
                best = (x0, y0, first)
                break
        if best:
            break
    if not best:
        return None
    x0, y0, color = best
    bg_x = x0 + min(b[0] for b in boxes) - 2
    line_h = font['faces'][face]['line_h']
    background = ['%02x%02x%02x' % tuple(picture.rows[y][bg_x * 3:bg_x * 3 + 3]) for y in range(y0, y0 + line_h)]
    return {'text': text, 'face': face, 'x': x0, 'y': y0, 'advance': advance, 'color': '%02x%02x%02x' % color,
            'bg_x': bg_x, 'background': background, **compare(picture, font, face, text, x0, y0, color, bg_x)}


def compare(picture, font, face, text, x0, y0, color, bg_x):
    """Draws `text` as the DMA2D would, over the background each row has at bg_x, and counts the pixels inside
    the glyphs' boxes that differ from the picture."""
    cov = font['coverage']
    boxes, _ = layout(font, face, text)
    drawn = {}
    for gx, gy, w, h, off in boxes:
        for j in range(h):
            y = y0 + gy + j
            row = picture.rows[y]
            bg = tuple(row[bg_x * 3:bg_x * 3 + 3])
            for i in range(w):
                x = x0 + gx + i
                under = drawn.get((x, y), bg)
                a = cov[off + j * w + i]
                drawn[(x, y)] = tuple(blend(under[k], color[k], a) for k in range(3))
    differ = sum(1 for (x, y), c in drawn.items() if tuple(picture.rows[y][x * 3:x * 3 + 3]) != c)
    return {'pixels': len(drawn), 'differ': differ}


# --- writing ---------------------------------------------------------------------------------------------------

def record(args):
    if args.reuse:
        write_data(args, Path(args.reuse))
    elif args.keep:
        run_system(args, Path(args.keep))
        write_data(args, Path(args.keep))
    else:
        with tempfile.TemporaryDirectory(prefix='atlas-glyphs-raw-') as raw:
            run_system(args, Path(raw))
            write_data(args, Path(raw))


def write_data(args, keep):
    """data/ from the font's source, the build, and a run's raw trace, profiles, DOM and screenshot in `keep`."""
    font = parse_font()
    regs = registers()
    foot = footprint(args.build)
    info = json.loads((keep / 'run.json').read_text(encoding='utf-8'))
    same = font['coverage'] in (args.build / 'kernel_linked.mbin').read_bytes()
    print(f'kernel_linked.mbin holds the {len(font["coverage"]):,} coverage bytes of font_sans.mln: {same}')
    programs = trace.load_programs(args.build)
    kernel = programs['kernel']

    # what one glyph costs
    raw = json.loads((keep / 'trace.json').read_text(encoding='utf-8'))
    calls = glyph_calls(raw, kernel)
    profile = profile_between(json.loads((keep / 'profile-before.json').read_text(encoding='utf-8')),
                              json.loads((keep / 'profile.json').read_text(encoding='utf-8')))
    source = source_of(kernel, line_table(args.build), profile)
    del raw
    # A glyph with a box goes to DMA2D; a space has none and returns before mask_blit; a glyph outside the clip
    # stops in clip_rect. Each kind: how many, and its instructions and calls by function, summed.
    kinds = {}
    for g in calls:
        kind = 'drawn' if g['calls'].get('graphics.dma_run') else 'clipped' if g['calls'].get('graphics.mask_blit') else 'blank'
        k = kinds.setdefault(kind, {'count': 0, 'instructions': [], 'own': {}, 'calls': {}})
        k['count'] += 1
        k['instructions'].append(sum(g['own'].values()))
        for name, n in g['own'].items():
            k['own'][name] = k['own'].get(name, 0) + n
        for name, n in g['calls'].items():
            k['calls'][name] = k['calls'].get(name, 0) + n
    interrupted = [g['irq'] for g in calls if g['irq']]
    date = info['date']
    out = HERE / 'data'
    out.mkdir(parents=True, exist_ok=True)

    # the screen
    dom = json.loads((keep / 'dom.json').read_text(encoding='utf-8'))
    nodes = {n['id']: n for n in dom['nodes']}
    window = next(n for n in dom['nodes'] if n['role'] == 'window' and n['name'] == 'Editor')
    text_node = next(n for n in dom['nodes'] if n['testId'] == 'editor-text')
    screen = pictures.read(keep / 'screen.png')
    wb, tb = window['bounds'], text_node['bounds']
    bold2, regular2 = 3, 1
    runs = []
    sample = find_run(screen, font, regular2, SAMPLE, (tb['x'] + 16, tb['y'] + 16))
    if sample:
        runs.append({'what': 'typed', **sample})
    title_text = window['text'] or window['name']
    title_w = layout(font, bold2, title_text)[1]
    title = find_run(screen, font, bold2, title_text, (wb['x'] + (wb['width'] - title_w) // 2, wb['y'] + 8))
    if title:
        runs.append({'what': 'title', **title})
    for n in dom['nodes']:
        if n['role'] == 'menubutton' and n['visible']:
            b = n['bounds']
            w = layout(font, regular2, n['name'])[1]
            got = find_run(screen, font, regular2, n['name'], (b['x'] + (b['width'] - w) // 2, b['y'] + (b['height'] - font['faces'][regular2]['line_h']) // 2))
            if got:
                runs.append({'what': 'menu', **got})
    if not runs:
        raise SystemExit('none of the text was found on the screen')
    left = wb['x']
    top = wb['y']
    bottom = max(r['y'] for r in runs) + font['faces'][regular2]['line_h'] + 12
    right = min(wb['x'] + wb['width'], max(r['x'] + r['advance'] for r in runs) + 40)
    crop = pictures.crop(screen, left, top, right - left, bottom - top)
    pictures.write(crop, out / 'screen.png')
    for r in runs:
        r['x'] -= left
        r['y'] -= top
        r['bg_x'] -= left
        print(f'{r["what"]}: {r["text"]!r} at ({r["x"]}, {r["y"]}) in #{r["color"]}: {r["differ"]} of {r["pixels"]} pixels differ')

    (out / 'font.json').write_text(json.dumps({
        'title': 'font_sans: MyOS の UI の文字', 'date': date, 'sources': info['sources'],
        'source_font': font['source_font'], 'first': font['first'], 'count': font['count'],
        'faces': font['faces'], 'coverage': base64.b64encode(font['coverage']).decode('ascii'),
        'in_kernel_image': same, 'footprint': foot, 'dma': regs,
    }, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    (out / 'cost.json').write_text(json.dumps({
        'title': f'Editor に「{SAMPLE}」を 1 文字ずつ打ったあいだの、文字を描く呼び出し', 'date': date,
        'sources': info['sources'], 'typed': SAMPLE, 'events': info['events'], 'truncated': info['truncated'],
        'glyph_calls': len(calls), 'kinds': kinds,
        'interrupts': {'glyph_calls': len(interrupted), 'instructions': sum(interrupted)},
        'source': source,
    }, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    (out / 'screen.json').write_text(json.dumps({
        'title': 'Editor の上のほう（ディスプレイの画素のまま）', 'date': date, 'sources': info['sources'],
        'origin': [left, top], 'display': [screen.width, screen.height], 'runs': runs,
    }, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    drawn = kinds.get('drawn', {'count': 0, 'instructions': [0]})
    print(f'wrote {out}: {len(calls)} draw_glyph calls, ' + ', '.join(f'{k} {v["count"]}' for k, v in kinds.items())
          + f'; a drawn one takes {sum(drawn["instructions"]) / max(1, drawn["count"]):,.0f} instructions on average; '
          f'screen.png {crop.width}x{crop.height}')


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--build', type=Path, default=ROOT / 'build')
    parser.add_argument('--myemu', type=Path, default=trace.DEFAULT_MYEMU)
    parser.add_argument('--keep', type=Path, help='keep the run\'s raw trace, profile and screenshot in this folder')
    parser.add_argument('--reuse', type=Path, help='write data/ from a run kept with --keep, without running the system')
    record(parser.parse_args())


if __name__ == '__main__':
    main()
