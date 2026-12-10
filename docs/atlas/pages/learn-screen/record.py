"""Records what the chapter 「画面」 shows: the code it reads and how x went from a DOM text node to the screen's pixels.

The code is cut from the commits the root pins (git show, not the working tree) by what the lines say, with
_course/excerpts.py, so the excerpts follow the code when it moves; a marker that no longer matches stops the
recorder. The numbers the figures take from the code (theme colours and sizes, the font's tables and the coverage
bytes of x, the 2D engine's registers and commands, the display's size) are read the same way.

The run is the one every chapter follows, x typed into the Editor (docs/atlas/pages/whole/data/films.json, from
whole/record_films.py). That recording keeps who had the CPU and the title request; this chapter needs the paint
itself, so `--run DIR` types the same key again with the same driver and keeps, in run.json beside this file:

- every call the two frames made, in order, from the emulator's trace of all calls: for each damaged rectangle each
  node the walk visited (matched to the DOM snapshot by walking the same tree the way dom_render.render does, and
  checked call for call), what drawing it cost, and every 2D command it gave the device (one graphics.dma_run each);
  the glyph x and the caret, function by function;
- the damage list itself, read from the kernel's RAM (dom.g_frame, dom.g_damage) right after each frame reached the
  screen, and every call that added to it;
- the profile of the key (instructions per address), for what dma_dest's line 368 costs and how often put_pixel
  stored a pixel;
- the DOM before and after, and the screen as each frame showed it: the pixels each frame changed, and the 225
  pixels of x and the 70 of the caret checked against what the code says the 2D engine writes.

The run is deterministic but for where a timer tick lands (the timer runs on the host's clock): --run checks that it
took exactly as many instructions as films.json, with the same frames and the same switches of thread, and tries
again if not. The guest runs only while a control request is served; memory.read runs nothing.

The exercises of 「やってみる」 are run the way a reader runs them (screen.py --profile, MyProfiler's annotate on
that profile, screen.py --shadow 24) and what they printed is kept in run.json; the pixels the bigger shadow changed
go to data/shadow-diff.png.

    python3 docs/atlas/pages/learn-screen/record.py               # from run.json and the pictures in data/
    python3 docs/atlas/pages/learn-screen/record.py --run DIR     # first type x again (about 20 s); the raw run stays in DIR
    python3 docs/atlas/pages/learn-screen/record.py --exercises   # run the exercises again (about 30 s)
"""
from __future__ import annotations

import argparse
import bisect
import datetime
import json
import re
import shutil
import sys
import time
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / 'data'
RUN = HERE / 'run.json'
WHOLE = HERE.parent / 'whole' / 'data'
sys.path.insert(0, str(HERE.parent / '_course'))
sys.dont_write_bytecode = True
from excerpts import cut, pins, show, sources  # noqa: E402

# id: (repository, file, [pieces], language); the pieces are _course/excerpts.py's.
EXCERPTS = {
    # 1: the tree the screen is drawn from
    'os.tree': ('system/MyOS', 'src/ui/dom/dom.mln', [('lines', '// One tree holds both the OS object model', 'z-order (later on top); bring_to_front re-links a window to the end.')], 'mln'),
    'os.node': ('system/MyOS', 'src/ui/dom/dom_model.model.mln', [('lines', 'entity Node max 512 {', 'u16 cursor;'), ('lines', 'Blob text;', 'Blob text;')], 'mln'),
    'os.scale': ('system/MyOS', 'src/ui/dom/dom.mln', [('lines', 'export const i32 BASE_DISPLAY_WIDTH = 1024;', 'return ui_metrics.scale_for(BASE_DISPLAY_WIDTH, BASE_DISPLAY_HEIGHT);', 1)], 'mln'),
    'os.scale_for': ('system/MyOS', 'src/ui/ui_metrics.mln', [('fn', 'export i32 scale_for(i32 base_width, i32 base_height)')], 'mln'),
    # 2: damage
    'os.edited': ('system/MyOS', 'src/ui/dom/dom_widgets.mln', [('fn', 'void edited(borrow NodeRow n, EditResult r)')], 'mln'),
    'os.damage_row': ('system/MyOS', 'src/ui/dom/dom.mln', [('fn', 'DamageRect extent_at(borrow NodeRow n, i32 x, i32 y)'), ('fn', 'export void damage_row(borrow NodeRow n)')], 'mln'),
    'os.damage_rect': ('system/MyOS', 'src/ui/dom/dom.mln', [('lines', 'export const i32 DAMAGE_MAX = 8;', 'i32 g_damage_count = 0;'),
                                                              ('fn', 'bool rects_touch(DamageRect a, DamageRect b)'), ('fn', 'void damage_rect(DamageRect rect)')], 'mln'),
    'os.take_damage': ('system/MyOS', 'src/ui/dom/dom.mln', [('fn', 'export i32 take_damage()')], 'mln'),
    'os.set_text': ('system/MyOS', 'src/ui/dom/dom.mln', [('fn', 'export void set_text(NodeId id, str text)')], 'mln'),
    'os.shadow': ('system/MyOS', 'src/ui/theme.mln', [('lines', 'export const i32 SHADOW_SIZE = 12;', 'export const i32 SHADOW_OFFSET = 5;')], 'mln'),
    # 3: the walk
    'os.render_scene': ('system/MyOS', 'src/ui/dom/dom_render.mln', [('fn', 'export void render_scene()')], 'mln'),
    'os.set_clip': ('system/MyOS', 'src/ui/graphics.unsafe.mln', [('fn', 'void sync_scissor()'), ('fn', 'export void set_clip(i32 x, i32 y, i32 w, i32 h)')], 'mln'),
    'os.paint_desktop': ('system/MyOS', 'src/ui/dom/dom_render.mln', [('fn', 'export void paint_desktop()')], 'mln'),
    'os.render': ('system/MyOS', 'src/ui/dom/dom_render.mln', [('fn', 'export void render(borrow NodeRow n)')], 'mln'),
    'os.in_paint': ('system/MyOS', 'src/ui/dom/dom.mln', [('fn', 'export bool node_intersects_paint(borrow NodeRow node)')], 'mln'),
    # 4: the hidden window
    'os.draw_window': ('system/MyOS', 'src/ui/dom/dom_render.mln', [('lines', '// Shadow first, then the body over it.', 'graphics.fill_round_rect(x, y, w, h, r, bg);')], 'mln'),
    'os.draw_terminal': ('system/MyOS', 'src/ui/dom/dom_render.mln', [('lines', 'export void draw_terminal(borrow NodeRow n) {', 'graphics.fill_rect(n.x, n.y, n.w, n.h, theme.TERMINAL_BG);'),
                                                                    ('lines', 'graphics.draw_mono(left, top + at * lh, piece, theme.TERMINAL_TEXT, s);', 'graphics.draw_mono(left, top + at * lh, piece, theme.TERMINAL_TEXT, s);')], 'mln'),
    # 5: the caret, a rectangle for the 2D engine
    'os.caret': ('system/MyOS', 'src/ui/dom/dom_render.mln', [('lines', 'caret_x = x + pad + graphics.text_width_n(label_4, cur - start, 0, s);', 'caret_y = ty;'),
                                                           ('lines', 'i32 caret = theme.CARET;', 'graphics.fill_rect(caret_x, caret_y + s, s, lh - 2 * s, caret);')], 'mln'),
    'os.fill_rect': ('system/MyOS', 'src/ui/graphics.unsafe.mln', [('fn', 'bool clip_rect(i32 x, i32 y, i32 w, i32 h)'), ('fn', 'export void fill_rect(i32 x, i32 y, i32 w, i32 h, i32 color)')], 'mln'),
    'os.dma': ('system/MyOS', 'src/ui/graphics.unsafe.mln', [('lines', 'i32 DMA2D_DEST_ADDR = 0x24000020;', 'i32 DMA2D_CMD_ADDR = 0x24000034;'),
                                                           ('fn', 'void dma_dest(i32 x, i32 y, i32 w, i32 h)'), ('fn', 'void dma_color(i32 color)'), ('fn', 'void dma_run(i32 cmd)')], 'mln'),
    'mlc.mul': ('toolchain/MyLangCompiler', 'src/backend/codegen/codegen_binop_math.c', [('lines', '// The target has no multiply instruction.', '// The target has no multiply instruction.'),
                                                                                         ('lines', '// Shift-and-add: for each bit of the count (r5), lowest first, add the', '// per bit of the count, at most 32 times'),
                                                                                         ('lines', 'sb_append(sb, "b_mul_loop_%d:\\n", lbl_mul);', 'sb_append(sb, "b_mul_end_%d:\\n", lbl_mul);')], 'c'),
    'emu.cmd': ('runtime/MyEmulator', 'src/machine/memory_bus.rs', [('lines', 'DMA2D_CMD_ADDR => self.service_dma2d(value),', 'DMA2D_CMD_ADDR => self.service_dma2d(value),')], 'rust'),
    'emu.fill': ('runtime/MyEmulator', 'src/machine/dma2d.rs', [('lines', 'if let Some((cx0, cy0, cx1, cy1)) = self.dma2d_scissor() {', 'y1 = (cy1 - dy).clamp(0, h as i64) as usize;'),
                                                              ('lines', 'fn run_dma2d(&mut self, cmd: u32, d: &Dest) {', 'DMA2D_CMD_BLEND_FILL => {', -1)], 'rust'),
    # 6: the glyph
    'os.draw_label': ('system/MyOS', 'src/ui/graphics.unsafe.mln', [('lines', '// Skip glyphs entirely outside the clip without touching DMA2D.', 'cx = cx + adv;')], 'mln'),
    'os.font': ('system/MyOS', 'src/ui/font_sans.mln', [('lines', '// Faces: 0=regular_1x, 1=regular_2x, 2=bold_1x, 3=bold_2x', '// Faces: 0=regular_1x, 1=regular_2x, 2=bold_1x, 3=bold_2x'),
                                                       ('lines', 'i32 face_line_h[4] =', 'i32 face_base[4] ='), ('fn', 'export i32 face_for(bool bold, i32 scale)'),
                                                       ('fn', 'i32 glyph_index(i32 face, i32 ch)'), ('fn', 'export i32 data(i32 face, i32 ch)')], 'mln'),
    'os.draw_glyph': ('system/MyOS', 'src/ui/graphics.unsafe.mln', [('fn', 'export i32 draw_glyph(i32 x, i32 y, i32 ch, i32 color, bool bold, i32 scale)')], 'mln'),
    'os.mask_blit': ('system/MyOS', 'src/ui/graphics.unsafe.mln', [('fn', 'export void mask_blit(i32 src, i32 stride, i32 x, i32 y, i32 w, i32 h, i32 color)')], 'mln'),
    'emu.mask': ('runtime/MyEmulator', 'src/machine/dma2d.rs', [('fn', 'pub fn blend_pixel(dst: u32, src: u32, a: u32) -> u32'),
                                                              ('lines', 'DMA2D_CMD_MASK_A8 => {', 'DMA2D_CMD_GRADIENT_V | DMA2D_CMD_GRADIENT_H => {', -1)], 'rust'),
    # 7: back to front
    'os.present': ('system/MyOS', 'src/ui/compositor.unsafe.mln', [('fn', 'void present_frame()')], 'mln'),
    'os.swap': ('system/MyOS', 'src/ui/graphics.unsafe.mln', [('lines', 'export const i32 VRAM_BASE = 0x30000000;', 'export const i32 VRAM_BASE = 0x30000000;'), ('fn', 'export void present()')], 'mln'),
    'emu.swap': ('runtime/MyEmulator', 'src/machine/memory_bus.rs', [('lines', 'DISPLAY_SWAP_ADDR => {', 'self.trace_swap();', 2)], 'rust'),
    'emu.front': ('runtime/MyEmulator', 'src/machine/display.rs', [('fn', 'pub fn swap(&mut self)')], 'rust'),
    'emu.scanout': ('runtime/MyEmulator', 'src/machine/host_display.rs', [('lines', '// Scan VRAM out to the window if at least one refresh interval has elapsed', 'let interval = Duration::from_nanos(1_000_000_000 / DISPLAY_REFRESH_HZ);'),
                                                                       ('lines', '// Scan out the front buffer once a program has swapped at least', 'let base = if display.swapped { &display.front } else { &display.vram };')], 'rust'),
    # 8: what it cost
    'os.put_pixel': ('system/MyOS', 'src/ui/graphics.unsafe.mln', [('fn', 'export void put_pixel(i32 x, i32 y, i32 color)')], 'mln'),
}

TYPED = 'x'
PICTURE_HALF = True    # the screen pictures in data/ are halved to the UI's own pixels, as chapter 1's are


# ---- facts read from the code at the pinned commits ----
def facts(repos):
    def num(pattern, source, where, group=1):
        m = re.search(pattern, source, re.M)
        if not m:
            sys.exit(f'{where}: no line matches {pattern!r} (the code moved; update record.py)')
        return int(m.group(group).replace('_', ''), 0)

    theme = show(repos, 'system/MyOS', 'src/ui/theme.mln')
    graphics = show(repos, 'system/MyOS', 'src/ui/graphics.unsafe.mln')
    dom = show(repos, 'system/MyOS', 'src/ui/dom/dom.mln')
    model = show(repos, 'system/MyOS', 'src/ui/dom/dom_model.model.mln')
    emu = show(repos, 'runtime/MyEmulator', 'src/constants.rs')
    conf = show(repos, 'runtime/MyEmulator', 'config/hardware.conf')
    fw = show(repos, 'system/MyFirmware', 'src/fw/main.unsafe.mln')
    font = show(repos, 'system/MyOS', 'src/ui/font_sans.mln')
    colours = {name: num(rf'export const i32 {name} = (0x[0-9A-Fa-f]+);', theme, 'theme.mln')
               for name in ('DESKTOP_TOP', 'DESKTOP_BOTTOM', 'ACCENT', 'TEXT_PRIMARY', 'WINDOW_BG', 'INPUT_BG', 'TERMINAL_BG', 'SHADOW_ALPHA_INACTIVE')
               if re.search(rf'export const i32 {name} = 0x', theme)}
    caret = re.search(r'export const i32 CARET = (\w+);', theme).group(1)
    colours['CARET'] = colours[caret] if caret in colours else num(r'export const i32 CARET = (0x[0-9A-Fa-f]+);', theme, 'theme.mln')
    regs = {name: int(v, 16) for name, v in re.findall(r'^i32 (DMA2D_\w+_ADDR|DISPLAY_SWAP_ADDR) = (0x[0-9A-Fa-f]+);', graphics, re.M)}
    cmds = {name: int(v) for name, v in re.findall(r'^i32 DMA2D_CMD_(\w+) = (\d+);', graphics, re.M)}

    def ints(name):
        m = re.search(rf'i32 {name}\[(\d+)\] = \{{([^}}]*)\}};', font)
        values = [int(v) for v in m.group(2).split(',')]
        if len(values) != int(m.group(1)):
            sys.exit(f'font_sans.mln: {name} has {len(values)} values, not {m.group(1)}')
        return values
    data = re.search(r'char g_data\[(\d+)\] = \{(.*?)\};', font, re.S)
    coverage = bytes(int(v, 16) for v in re.findall(r'0x([0-9A-Fa-f]{2})', data.group(2)))
    faces = dict((int(k), v) for k, v in re.findall(r'(\d+)=(\w+)', re.search(r'// Faces: (.*)', font).group(1)))
    face_base, line_h, ascent = ints('face_base'), ints('face_line_h'), ints('face_ascent')
    scale = min(num(r'^display_width=(\d+)', conf, 'hardware.conf') // num(r'export const i32 BASE_DISPLAY_WIDTH = (\d+);', dom, 'dom.mln'),
                num(r'^display_height=(\d+)', conf, 'hardware.conf') // num(r'export const i32 BASE_DISPLAY_HEIGHT = (\d+);', dom, 'dom.mln'))
    face = 1 if scale >= 2 else 0   # font_sans.face_for(false, scale)
    index = face_base[face] + ord(TYPED) - 0x20
    glyph = {k: ints(f'g_{k}')[index] for k in ('adv', 'bx', 'by', 'w', 'h', 'off')}
    glyph.update({'face': face, 'face_name': faces[face], 'index': index, 'face_base': face_base[face], 'char': TYPED,
                  'coverage': list(coverage[glyph['off']:glyph['off'] + glyph['w'] * glyph['h']])})
    tables = {k: ints(f'g_{k}') for k in ('adv', 'bx', 'by', 'w', 'h', 'off')}
    # the rows around it, for the picture of the tables: [index, char, adv, bx, by, w, h, off]
    glyph['rows'] = [[i, chr(0x20 + i - face_base[face]), *[tables[k][i] for k in ('adv', 'bx', 'by', 'w', 'h', 'off')]]
                     for i in range(index - 2, index + 3)]
    kinds = re.search(r'export enum NodeKind \{(.*?)\}', dom, re.S).group(1)
    kinds = [k.strip() for k in re.sub(r'//[^\n]*', '', kinds).split(',') if k.strip()]
    return {
        'kinds': kinds,
        'display_w': num(r'^display_width=(\d+)', conf, 'hardware.conf'),
        'display_h': num(r'^display_height=(\d+)', conf, 'hardware.conf'),
        'base_w': num(r'export const i32 BASE_DISPLAY_WIDTH = (\d+);', dom, 'dom.mln'),
        'base_h': num(r'export const i32 BASE_DISPLAY_HEIGHT = (\d+);', dom, 'dom.mln'),
        'scale': scale,
        'node_max': num(r'entity Node max (\d+)', model, 'dom_model.model.mln'),
        'damage_max': num(r'export const i32 DAMAGE_MAX = (\d+);', dom, 'dom.mln'),
        'shadow_size': num(r'export const i32 SHADOW_SIZE = (\d+);', theme, 'theme.mln'),
        'shadow_offset': num(r'export const i32 SHADOW_OFFSET = (\d+);', theme, 'theme.mln'),
        'shadow_alpha': num(r'export const i32 SHADOW_ALPHA = (\d+);', theme, 'theme.mln'),
        'input_radius': num(r'export const i32 INPUT_RADIUS = (\d+);', theme, 'theme.mln'),
        'colours': colours,
        'vram_base': num(r'export const i32 VRAM_BASE = (0x[0-9A-Fa-f]+);', graphics, 'graphics.unsafe.mln'),
        'emu_vram_base': num(r'pub const VRAM_BASE: u32 = (0x[\da-fA-F_]+);', emu, 'constants.rs'),
        'regs': regs, 'cmds': cmds,
        'refresh_hz': num(r'pub const DISPLAY_REFRESH_HZ: u64 = (\d+);', emu, 'constants.rs'),
        'kernel_base': num(r'i32 KERNEL_BASE = (0x[\da-fA-F]+);', fw, 'MyFirmware main'),
        'kernel_block': num(r'i32 KERNEL_BLOCK = (\d+);', fw, 'MyFirmware main'),
        'block_bytes': num(r'i32 BLOCK_BYTES = (\d+);', fw, 'MyFirmware main'),
        'font': {'source': re.search(r'// Source font: (.*)', font).group(1).strip(), 'faces': [faces[i] for i in sorted(faces)],
                 'count': num(r'i32 GLYPH_COUNT = (\d+);', font, 'font_sans.mln'), 'face_base': face_base, 'line_h': line_h, 'ascent': ascent,
                 'bytes': len(coverage), 'x': glyph},
    }


# ---- the run: type x once more, with every call traced and the damage list read from RAM after each frame ----
SYMBOLS = ('g_damage', 'g_damage_count', 'g_frame', 'g_paint', 'g_data-[font_sans', 'theme_SHADOW_SIZE')


def symbol_map(path):
    out = {}
    for line in path.read_text(encoding='utf-8').splitlines():
        if line.startswith('0x'):
            address, _, name = line.partition(' ')
            out[name] = int(address, 16)
    return out


def kernel_symbol(symbols, name):
    for full, address in symbols.items():
        if full == name or full.startswith(name + '-[') or (name.endswith('[font_sans') and full.startswith(name)):
            return address
    sys.exit(f'kernel_linked.mbin.map has no {name}')


def take_run(raw, glyph):
    """Types x into the Editor as whole/record_films.py does, with the profile reset just before the key, and reads
    the damage list from RAM after each request that let the guest run. Leaves trace.json, profile.json, frames/,
    dom-before.json, dom-after.json and reads.json in raw."""
    sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
    sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
    from myprofiler import pictures, session, trace
    from mydomtester import MyOS, expect
    if raw.exists():
        shutil.rmtree(raw)
    raw.mkdir(parents=True)
    trace.copy_build(ROOT / 'build', raw)
    programs = trace.load_programs(raw)
    trace.thread_variable(raw)
    symbols = symbol_map(raw / 'kernel_linked.mbin.map')
    places = {'g_damage': (kernel_symbol(symbols, 'g_damage'), 128), 'g_damage_count': (kernel_symbol(symbols, 'g_damage_count'), 4),
              'g_frame': (kernel_symbol(symbols, 'g_frame'), 128), 'g_paint': (kernel_symbol(symbols, 'g_paint'), 16),
              'glyph': (kernel_symbol(symbols, 'g_data-[font_sans') + glyph['off'], glyph['w'] * glyph['h'])}
    reads = []

    def read(os, label, reply=None):
        row = {'label': label, 'frame': (reply or {}).get('frame')}
        for name, (address, length) in places.items():
            if name == 'glyph':
                continue
            row[name] = os._request('memory.read', {'address': address, 'length': length})['hex']
        reads.append(row)

    flags = [*session.emulator_arguments(raw, raw / 'profile-boot.json'), '--timer-interval', str(trace.TIMER_INTERVAL_US)]
    with MyOS.launch(raw / 'firmware_linked.mbin', disk=raw / 'disk.img', myemu_path=ROOT / 'runtime/MyEmulator/target/release/myemu', extra_args=flags) as os:
        expect(os.get_by_role('window', name='Editor')).to_be_visible()
        expect(os.get_by_role('window', name='Terminal')).to_be_visible()
        os.raise_window('Editor')
        os.get_by_test_id('editor-text').click()
        before = os.snapshot()
        settled = time.monotonic() + 2
        while time.monotonic() < settled:   # let the click's events play out
            after = os.snapshot()
            if after.revision == before.revision:
                break
            before = after
        (raw / 'dom-before.json').write_text(json.dumps(os._request('dom.snapshot', {})), encoding='utf-8')
        frames = raw / 'frames'
        frames.mkdir()
        os._request('screen.screenshot', {'path': str(frames / 'before.png')})
        screen = pictures.read(frames / 'before.png')
        read(os, 'before')
        # the coverage bytes of the glyph, as the kernel's RAM holds them
        address, length = places['glyph']
        glyph_ram = {'address': address}
        os._request('profile.reset', {})
        os._request('trace.start', {'all': True, 'interrupts': True, 'limit': 3_000_000,
                                    'frames': {'x': 0, 'y': 0, 'width': screen.width, 'height': screen.height}})
        reply = os._request('input.key.type', {'text': TYPED})   # runs the guest until a frame reaches the screen
        read(os, 'input.key.type', reply)
        follower = trace.Follower(os, programs)
        follower.read()
        deadline = time.monotonic() + 60
        while not follower.settled() and time.monotonic() < deadline:
            reply = os._request('screen.next_frame', {}, timeout=30)
            read(os, 'screen.next_frame', reply)
            follower.read()
        if not follower.settled():
            sys.exit('the Editor had not gone idle, or the screen had not shown its last request')
        os._request('trace.stop', {})
        os._request('profile.write', {'path': str(raw / 'profile.json')})
        os._request('trace.write', {'path': str(raw / 'trace.json'), 'frames': str(frames)}, timeout=120)
        (raw / 'dom-after.json').write_text(json.dumps(os._request('dom.snapshot', {})), encoding='utf-8')
        glyph_ram['hex'] = os._request('memory.read', {'address': address, 'length': length})['hex']
    (raw / 'reads.json').write_text(json.dumps({'places': {k: v[0] for k, v in places.items()}, 'reads': reads, 'font_sans_g_data': glyph_ram}), encoding='utf-8')


class NotTheRun(Exception):
    """The run went otherwise than films.json's. Where a timer tick lands is not part of that: the timer runs on the
    host's clock, so a tick that cuts a long paint in two can come a few hundred instructions earlier or later from one
    run to the next."""


# ---- the trace as a tree of calls, each thread with its own stack, interrupts as frames of their own ----
class Call:
    __slots__ = ('name', 'a', 'b', 'own', 'kids', 'parent', 'irq')

    def __init__(self, name, a, parent, irq=False):
        self.name, self.a, self.b, self.own, self.kids, self.parent, self.irq = name, a, None, 0, [], parent, irq

    def ins(self):
        """Instructions run inside this call, without the interrupts that came meanwhile."""
        return self.own + sum(k.ins() for k in self.kids if not k.irq)

    def walk(self, depth=0):
        """This call and every call under it, outside interrupts."""
        yield self, depth
        for k in self.kids:
            if not k.irq:
                yield from k.walk(depth + 1)

    def find(self, name):
        return [c for c, _ in self.walk() if c.name == name]


def call_tree(t, fn):
    start = t['started']['retired']
    roots, stacks = {}, {}
    cur, last = t['events'][0]['thread'], start
    for e in t['events']:
        r, n = e['retired'] - start, e['retired'] - last
        last = e['retired']
        st = stacks.get(cur)
        if n:
            (st[-1] if st else roots.setdefault(cur, Call(f'thread {cur}', 0, None))).own += n
        kind = e['kind']
        if kind == 'switch':
            cur = e['thread']
            continue
        st = stacks.setdefault(e['thread'], [])
        if not st:
            st.append(roots.setdefault(e['thread'], Call(f'thread {e["thread"]}', 0, None)))
        if kind == 'enter':
            c = Call(fn(e), r, st[-1])
            st[-1].kids.append(c)
            st.append(c)
        elif kind == 'exit':
            name = fn(e)
            if any(x.name == name for x in st[1:]):
                while len(st) > 1:
                    x = st.pop()
                    x.b = r
                    if x.name == name:
                        break
        elif kind == 'irq':
            c = Call('IRQ', r, st[-1], irq=True)
            st[-1].kids.append(c)
            st.append(c)
        elif kind == 'iret':
            while len(st) > 1:
                x = st.pop()
                x.b = r
                if x.irq:
                    break
        elif kind == 'swap':
            c = Call('SWAP', r, st[-1])
            c.b = r
            st[-1].kids.append(c)
    end = t['events'][-1]['retired'] - start
    for st in stacks.values():
        for x in st:
            if x.b is None:
                x.b = end
    return roots, end


def words(hexed):
    """Big-endian 32-bit words, as the machine stores them."""
    raw = bytes.fromhex(hexed)
    return [int.from_bytes(raw[i:i + 4], 'big', signed=True) for i in range(0, len(raw), 4)]


def rects(hexed, count):
    w = words(hexed)
    return [w[4 * i:4 * i + 4] for i in range(count)]


# the DOM as dom_render walks it: each desktop child but the taskbar and the menu, then the taskbar
def walk_plan(dom, rect, scale, shadow, offset):
    nodes = dom['nodes']
    by = {n['id']: n for n in nodes}
    kids = {}
    for n in nodes:
        kids.setdefault(n['parent'], []).append(n['id'])

    def extent(n):
        b = n['bounds']
        x, y, w, h = b['x'], b['y'], b['width'], b['height']
        if n['role'] == 'window':
            x, y, w, h = x - shadow * scale, y - shadow * scale, w + 2 * shadow * scale, h + 2 * shadow * scale + offset * scale
        return [x, y, x + w, y + h]

    def touches(e):
        return not (e[2] <= rect[0] or e[3] <= rect[1] or e[0] >= rect[2] or e[1] >= rect[3])

    out = []

    def render(nid, depth):
        n = by[nid]
        if not n['visible']:
            out.append({'id': nid, 'depth': depth, 'drew': False, 'hidden': True})
            return
        hit = touches(extent(n))
        out.append({'id': nid, 'depth': depth, 'drew': hit, 'extent': extent(n)})
        if n['role'] == 'window' and not hit:   # a window clips its children (dom.clips_children)
            return
        for c in kids.get(nid, []):
            render(c, depth + 1)
    desk = next(n['id'] for n in nodes if n['role'] == 'desktop')
    bar = next(n['id'] for n in nodes if n['role'] == 'toolbar')
    for c in kids[desk]:
        if c != bar:
            render(c, 0)
    render(bar, 0)
    return out


DRAWERS = {'dom_render.draw_window': 'window', 'dom_render.draw_terminal': 'terminal', 'dom_render.draw_text_area': 'textarea',
           'dom_render.draw_menu_button': 'menubutton', 'dom_render.draw_text_node': 'text', 'dom_render.draw_taskbar': 'toolbar'}
PRIMS = ('graphics.fill_gradient_v', 'graphics.draw_shadow', 'graphics.fill_round_rect', 'graphics.draw_round_rect', 'graphics.blend_rect',
         'graphics.fill_rect', 'graphics.mask_blit', 'graphics.fill_disc', 'graphics.draw_line', 'graphics.put_pixel')


def commands(call):
    """The 2D commands under a call, in order: for each graphics.dma_run, the primitive that gave it."""
    out = []
    for c, _ in call.walk():
        if c.irq or c.name != 'graphics.dma_run':
            continue
        p = c.parent
        while p is not None and p.name not in PRIMS:
            p = p.parent
        out.append(p.name.split('.', 1)[1] if p is not None else '?')
    return out


def breakdown(call):
    """[[function, instructions inside it (no interrupts), calls]] for each direct callee, merged by name, in order."""
    rows = {}
    for k in call.kids:
        if k.irq:
            continue
        row = rows.setdefault(k.name, [k.name, 0, 0])
        row[1] += k.ins()
        row[2] += 1
    return list(rows.values())


def summarize(raw, films, repos, f):
    sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
    from myprofiler import pictures, trace
    programs = trace.load_programs(raw)
    t = json.loads((raw / 'trace.json').read_text(encoding='utf-8'))
    p = json.loads((raw / 'profile.json').read_text(encoding='utf-8'))
    reads = json.loads((raw / 'reads.json').read_text(encoding='utf-8'))
    spaces = {s['space']: trace.identify(s, programs) for s in t['spaces']}
    spaces[0] = 'kernel'
    kernel = programs['kernel']

    def fn(e):
        prog = kernel if e['space'] == 0 else programs.get(spaces.get(e['space'], ''))
        found = prog.function_at(e['pc']) if prog else None
        return found.name if found else f"{e['pc']:#010x}"

    # The trace can go on after the Editor went idle (the trace stops once the follower has seen it, a request
    # later on a slow host): the run is films.json's if its first films['end'] instructions are, event for event.
    start = t['started']['retired']
    events = [e for e in t['events'] if e['retired'] - start <= films['end']]
    end = events[-1]['retired'] - start
    order = [e['thread'] for e in events if e['kind'] == 'switch']
    swaps = [[e['retired'] - start, e.get('frame')] for e in events if e['kind'] == 'swap']
    want = [b[2] for b in films['bands'][1:]]
    if end != films['end'] or len(events) != films['events'] or swaps != films['swaps'] or order != want:
        raise NotTheRun(f'{end:,} instructions, {len(events):,} events, frames {swaps}, threads {order}; films.json: '
                        f'{films["end"]:,}, {films["events"]:,}, {films["swaps"]}, {want}')
    t = {**t, 'events': events}
    roots, _ = call_tree(t, fn)
    comp = roots[0]
    dom0 = json.loads((raw / 'dom-before.json').read_text(encoding='utf-8'))
    dom1 = json.loads((raw / 'dom-after.json').read_text(encoding='utf-8'))
    scale, shadow, offset = f['scale'], f['shadow_size'], f['shadow_offset']

    # the damage list as RAM held it once each frame was on the screen (memory.read runs nothing)
    reads_by_frame = {}
    for row in reads['reads']:
        if row['frame'] is not None and row['frame'] not in reads_by_frame:
            reads_by_frame[row['frame']] = row
    first = min(reads_by_frame) if reads_by_frame else None

    # every call that added to the damage list, and where each frame took it
    damage = []
    for c, _ in comp.walk():
        if c.name in ('dom.damage_rect', 'dom.damage_apart'):
            chain, q = [], c.parent
            while q is not None and len(chain) < 6:
                chain.append(q.name)
                q = q.parent
            damage.append({'at': c.a, 'via': chain})
        elif c.name == 'dom.take_damage':
            damage.append({'at': c.a, 'take': True})

    # each frame: its paint, rectangle by rectangle, node by node, command by command
    frames = []
    for i, pf in enumerate(comp.find('compositor.present_frame')):
        scene = pf.find('dom_render.render_scene')[0]
        desks = scene.find('dom_render.paint_desktop')
        ram = reads_by_frame.get(first + i) if first is not None else None
        got = rects(ram['g_frame'], len(desks)) if ram else []
        # the list RAM kept must be the one this frame walked: as many rectangles as paint_desktop calls
        parts = []
        for j, pd in enumerate(desks):
            rect = got[j] if j < len(got) else None
            plan = walk_plan(dom0 if i == 0 else dom1, rect, scale, shadow, offset)
            calls = pd.find('dom_render.render')
            if len(calls) != len(plan):
                sys.exit(f'frame {i} rectangle {j}: the trace has {len(calls)} render calls, the walk of the DOM {len(plan)}')
            walk = []
            for step, c in zip(plan, calls):
                drew = [k for k in c.kids if k.name == 'dom_render.draw_node']
                if bool(drew) != step['drew']:
                    sys.exit(f'frame {i} rectangle {j}: node {step["id"]} was {"drawn" if drew else "skipped"}, the walk says otherwise')
                drawer = next((g.name for k in drew for g in k.kids if g.name in DRAWERS), None)
                node = next(n for n in dom0['nodes'] if n['id'] == step['id'])
                if drawer and DRAWERS[drawer] != node['role']:
                    sys.exit(f'frame {i}: node {step["id"]} ({node["role"]}) was drawn by {drawer}')
                own = c.ins() - sum(k.ins() for k in c.kids if k.name == 'dom_render.render')
                walk.append({'id': step['id'], 'depth': step['depth'], 'drew': step['drew'], 'at': c.a, 'ins': own,
                             'draw': sum(k.ins() for k in drew), 'cmds': [x for k in drew for x in commands(k)],
                             'glyphs': sum(len(k.find('graphics.mask_blit')) for k in drew)})
            tops = [k for k in pd.kids if k.name == 'dom_render.render']
            gradient = [k for k in pd.kids if k.name == 'graphics.fill_gradient_v']
            parts.append({'rect': rect, 'at': pd.a, 'end': pd.b, 'ins': pd.ins(), 'background': sum(g.ins() for g in gradient),
                          'tops': [{'id': plan_id, 'ins': k.ins(), 'cmds': commands(k), 'glyphs': len(k.find('graphics.mask_blit'))}
                                   for plan_id, k in zip([s['id'] for s in plan if s['depth'] == 0], tops)],
                          'walk': walk, 'cmds': commands(pd)})
        swap = next(c for c in pf.find('SWAP'))
        frames.append({'at': pf.a, 'end': pf.b, 'swap': swap.a, 'ins': pf.ins(), 'span': pf.b - pf.a,
                       'scene': scene.ins(), 'rects': [x['rect'] for x in parts], 'parts': parts,
                       'cmds': commands(pf), 'glyphs': len(pf.find('graphics.mask_blit')),
                       'damage_count_after': words(ram['g_damage_count'])[0] if ram else None,
                       'ram_frame': ram['g_frame'] if ram else None})
    if [fr['swap'] for fr in frames] != [s[0] for s in swaps]:
        sys.exit('the frames painted are not the frames presented')

    # the glyph x and the caret: the calls inside draw_text_area of the first frame
    area = comp.find('compositor.present_frame')[0].find('dom_render.draw_text_area')[0]
    glyph = area.find('graphics.draw_glyph')[0]
    caret = [k for k in area.kids if k.name == 'graphics.fill_rect'][0]
    mask = glyph.find('graphics.mask_blit')[0]
    text_area = {'at': area.a, 'end': area.b, 'ins': area.ins(), 'parts': breakdown(area), 'cmds': commands(area),
                 'glyph': {'at': glyph.a, 'end': glyph.b, 'ins': glyph.ins(), 'parts': breakdown(glyph), 'mask': breakdown(mask),
                           'index_calls': len(glyph.find('font_sans.glyph_index')), 'index_ins': sum(c.ins() for c in glyph.find('font_sans.glyph_index'))},
                 'caret': {'at': caret.a, 'end': caret.b, 'ins': caret.ins(), 'parts': breakdown(caret)}}

    # where the paint's instructions went: each function's own instructions in the two frames, without interrupts
    own, calls = Counter(), Counter()
    for pf in comp.find('compositor.present_frame'):
        for c, _ in pf.walk():
            if c.name != 'SWAP':
                own[c.name] += c.own
                calls[c.name] += 1
    hot = [[name, n, calls[name]] for name, n in own.most_common(16)]

    # the profile: what line 368 of dma_dest (the address) cost, and how often put_pixel stored a pixel
    hits = Counter()
    for h in p['pc_hits']:
        if h['space'] == 0:
            hits[h['pc']] += h['hits']
    rows, files = [], {}
    for line in (raw / 'kernel_linked.mbin.lines').read_text(encoding='utf-8').splitlines():
        kind, _, rest = line.partition(' ')
        if kind == 'file':
            index, _, path = rest.partition(' ')
            files[index] = trace.relative(path)
        elif kind == 'line':
            address, index, number, cost = rest.split(' ')
            rows.append((int(address, 16), files[index], int(number), cost))
    rows.sort()
    starts = [r[0] for r in rows]

    def lines_of(name):
        func = kernel.find(name)
        stop = kernel.starts[kernel.starts.index(func.pc) + 1]
        out = {}
        for pc in range(func.pc, stop, 4):
            _, _, number, cost = rows[bisect.bisect_right(starts, pc) - 1]
            key = f'{number}:{cost}'
            out[key] = out.get(key, 0) + hits.get(pc, 0)
        entry = next(x for x in p['functions'] if x['space'] == 0 and x['entry'] == func.pc)
        return {'lines': out, 'self': entry['self'], 'calls': entry['calls'], 'file': func.file}
    profile = {name: lines_of(name) for name in ('graphics.dma_dest', 'graphics.put_pixel', 'graphics.draw_line')}
    # The profile ran until the trace stopped. These functions draw, and only a paint calls them: if the profile
    # counted as many calls of each as the two frames made, its counts for them are the two frames' own.
    for name, row in profile.items():
        made = sum(len(r.find(name)) for r in roots.values())
        if row['calls'] != made:
            raise NotTheRun(f'the profile counted {row["calls"]} calls of {name}, the two frames {made}')

    # the screen: the pixels each frame changed, and x and the caret against what the code says the device writes
    shots = {'before': pictures.read(raw / 'frames' / 'before.png')}
    for _, n in swaps:
        shots[str(n)] = pictures.read(raw / 'frames' / f'frame-{n}.png')

    def changed(a, b):
        count, box = 0, [None, None, None, None]
        for y in range(a.height):
            ra, rb = a.rows[y], b.rows[y]
            if ra == rb:
                continue
            for x in range(a.width):
                if ra[x * 3:x * 3 + 3] != rb[x * 3:x * 3 + 3]:
                    count += 1
                    box = [x if box[0] is None else min(box[0], x), y if box[1] is None else min(box[1], y),
                           x if box[2] is None else max(box[2], x), y if box[3] is None else max(box[3], y)]
        return {'pixels': count, 'box': box}
    names = list(shots)
    for k, (a, b) in enumerate(zip(names, names[1:])):
        frames[k]['changed'] = changed(shots[a], shots[b])
        frames[k]['changed']['boxes'] = changed_boxes(shots[a], shots[b])

    def px(pic, x, y):
        r = pic.rows[y]
        return (r[x * 3] << 16) | (r[x * 3 + 1] << 8) | r[x * 3 + 2]
    text = next(n for n in dom0['nodes'] if n['testId'] == 'editor-text')
    b = text['bounds']
    s = scale
    pad = 8 * s                                                   # draw_text_area: i32 pad = 8 * s
    g = f['font']['x']
    pen_x, line_y = b['x'] + pad, b['y'] + pad
    gx, gy = pen_x + g['bx'], line_y + g['by']
    lh = f['font']['line_h'][g['face']]
    caret_box = [pen_x + g['adv'], line_y + s, s, lh - 2 * s]     # fill_rect(caret_x, caret_y + s, s, lh - 2 * s)
    old_caret = [pen_x, line_y + s, s, lh - 2 * s]

    def blend(dst, src, a):                                       # dma2d.rs blend_pixel
        if a == 0:
            return dst
        if a >= 255:
            return src & 0xFFFFFF
        return sum(((((dst >> sh) & 255) * (255 - a) + ((src >> sh) & 255) * a + 127) // 255) << sh for sh in (0, 8, 16))
    frame0 = shots['0']
    bg = f['colours']['INPUT_BG']
    colour = f['colours']['TEXT_PRIMARY']
    differ = sum(1 for j in range(g['h']) for i in range(g['w'])
                 if px(frame0, gx + i, gy + j) != blend(bg, colour, g['coverage'][j * g['w'] + i]))
    caret_px = {px(frame0, caret_box[0] + i, caret_box[1] + j) for i in range(caret_box[2]) for j in range(caret_box[3])}
    old_px = {px(shots['before'], old_caret[0] + i, old_caret[1] + j) for i in range(old_caret[2]) for j in range(old_caret[3])}
    covered = sum(1 for a in g['coverage'] if a)
    # the coverage bytes the RAM held are the source's
    in_ram = list(bytes.fromhex(reads['font_sans_g_data']['hex'])) == g['coverage']
    checks = {'glyph_pixels': g['w'] * g['h'], 'glyph_differ': differ, 'glyph_covered': covered, 'glyph_in_ram': in_ram,
              'glyph_at': [gx, gy], 'pen': [pen_x, line_y], 'caret': caret_box, 'old_caret': old_caret,
              'caret_colours': sorted(caret_px), 'old_caret_colours': sorted(old_px), 'glyph_address': reads['places']['glyph'],
              'sample': [[i, j, g['coverage'][j * g['w'] + i], px(frame0, gx + i, gy + j)] for j, i in ((0, 1), (6, 7), (14, 0))]}
    if differ or caret_px != {f['colours']['CARET']} or not in_ram:
        sys.exit(f'the screen is not what the code says: {differ} glyph pixels differ, caret {caret_px}, coverage in RAM {in_ram}')

    # the pictures the figures draw on, at the UI's own pixels, and the corner around x at the display's
    OUT.mkdir(exist_ok=True)
    for old in [*OUT.glob('screen-*.png'), *OUT.glob('corner-*.png')]:
        old.unlink()
    for key, shot in shots.items():
        pictures.write(halve(pictures, shot), OUT / f'screen-{key}.png')
    corner = [b['x'], b['y'], 48, 64]
    for key in ('before', '0'):
        pictures.write(pictures.crop(shots[key], *corner), OUT / f'corner-{key}.png')

    nodes = [{'id': n['id'], 'parent': n['parent'], 'role': n['role'], 'name': n['name'], 'test': n['testId'],
              'box': [n['bounds'][k] for k in ('x', 'y', 'width', 'height')], 'visible': n['visible'], 'focused': n['focused'],
              'enabled': n['enabled'], 'hit': n['hitTestable'],
              'before': n['text'], 'after': next((m['text'] for m in dom1['nodes'] if m['id'] == n['id']), None)} for n in dom0['nodes']]
    build = trace.build_info(raw, programs)
    return {
        'title': 'x を Editor に 1 回打った：2 枚の絵を描いた呼び出しと、傷の表と、画素',
        'date': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
        'sources': build['sources'], 'end': end, 'events': len(events), 'swaps': swaps, 'threads': order,
        'frames': frames, 'damage': damage, 'text_area': text_area, 'hot': hot, 'profile': profile,
        'checks': checks, 'corner': corner, 'nodes': nodes, 'revision': [dom0['revision'], dom1['revision']],
        'paint_total': sum(fr['ins'] for fr in frames),
    }


def changed_boxes(a, b, gap=24):
    """The pixels that differ between two frames, in boxes: pixels closer than gap share one. [x, y, w, h, pixels]
    (chapter 1's record.py groups them the same way)."""
    boxes = []
    for y in range(a.height):
        ra, rb = a.rows[y], b.rows[y]
        if ra == rb:
            continue
        for x in range(a.width):
            if ra[x * 3:x * 3 + 3] == rb[x * 3:x * 3 + 3]:
                continue
            for bx in boxes:
                if bx[0] - gap <= x <= bx[2] + gap and bx[1] - gap <= y <= bx[3] + gap:
                    bx[0], bx[1], bx[2], bx[3], bx[4] = min(bx[0], x), min(bx[1], y), max(bx[2], x), max(bx[3], y), bx[4] + 1
                    break
            else:
                boxes.append([x, y, x, y, 1])
    merged = True
    while merged:
        merged = False
        for i in range(len(boxes)):
            for j in range(i + 1, len(boxes)):
                p, q = boxes[i], boxes[j]
                if p[0] - gap <= q[2] and q[0] - gap <= p[2] and p[1] - gap <= q[3] and q[1] - gap <= p[3]:
                    boxes[i] = [min(p[0], q[0]), min(p[1], q[1]), max(p[2], q[2]), max(p[3], q[3]), p[4] + q[4]]
                    del boxes[j]
                    merged = True
                    break
            if merged:
                break
    return [[x0, y0, x1 - x0 + 1, y1 - y0 + 1, n] for x0, y0, x1, y1, n in boxes]


def halve(pictures, picture):
    """The picture at half its size, each pixel the mean of four: the UI draws at twice its own pixels."""
    rows, w = [], picture.width // 2
    for y in range(0, picture.height - 1, 2):
        a, b, row = picture.rows[y], picture.rows[y + 1], bytearray(w * 3)
        for i in range(w * 3):
            c = (i // 3) * 6 + i % 3
            row[i] = (a[c] + a[c + 3] + b[c] + b[c + 3] + 2) >> 2
        rows.append(bytes(row))
    return pictures.Picture(w, len(rows), rows)


# ---- the exercises of 「やってみる」: run as a reader would, their output kept as it came ----
SHADOW = 24   # the shadow size the third exercise writes into its copy of the disk


def exercises(f):
    """Runs screen.py --profile, MyProfiler's annotate on its profile and screen.py --shadow, and keeps what they
    printed, with the home folder's name cut out; the pixels the shadow changed go to data/shadow-diff.png."""
    import subprocess
    sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
    from myprofiler import pictures

    def run(cmd):
        got = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, timeout=300)
        if got.returncode:
            sys.exit(f'{" ".join(cmd)} failed:\n{got.stdout}{got.stderr}')
        return got.stdout.replace(str(ROOT.parent), '/home/…')
    shown = ' '.join
    shot = ['python3', 'docs/atlas/pages/learn-screen/screen.py', '--profile']
    profile = 'build/course-sandbox/learn-screen/shot/profile.json'
    annotate = ['python3', 'tools/MyProfiler/myprofiler.py', 'annotate', 'ui/graphics.unsafe.mln', profile]
    shadow = ['python3', 'docs/atlas/pages/learn-screen/screen.py', '--shadow', str(SHADOW)]
    out = {'shot': {'cmd': shown(shot), 'out': run(shot)}}
    lines = run(annotate).splitlines()
    head = lines[0]
    body = [line for line in lines if re.match(r'^\s*\d*\s+[\d.]*%?\s+(36[2-9]|37[01])\s', line)]
    out['annotate'] = {'cmd': shown(annotate), 'out': '\n'.join([head, '…', *body, '…'])}
    out['shadow'] = {'cmd': shown(shadow), 'out': run(shadow), 'size': SHADOW}
    second = re.search(r'2 枚目:.*?傷 \d+ つ: (.*?)。', out['shadow']['out']).group(1)
    found = re.findall(r'\((\d+), (\d+)\)-\((\d+), (\d+)\)', second)
    out['shadow']['rects'] = [[int(v) for v in r] for r in found]
    diff = pictures.read(ROOT / 'build' / 'course-sandbox' / 'learn-screen' / f'shadow-{SHADOW}' / 'diff.png')
    OUT.mkdir(exist_ok=True)
    pictures.write(halve(pictures, halve(pictures, diff)), OUT / 'shadow-diff.png')
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--run', type=Path, metavar='DIR', help='type x again first, keeping the raw run in DIR (on /home: the disk image is copied there)')
    ap.add_argument('--raw', type=Path, metavar='DIR', help='only read again a run kept in DIR by --run')
    ap.add_argument('--tries', type=int, default=4, help='runs to take, at most, until one is films.json\'s (default 4)')
    ap.add_argument('--exercises', action='store_true', help='run the exercises of 「やってみる」 again and keep what they print (about 40 s)')
    args = ap.parse_args()
    repos = pins()
    films = json.loads((WHOLE / 'films.json').read_text(encoding='utf-8'))
    f = facts(repos)
    if args.run or args.raw:
        for attempt in range(1, (args.tries if args.run else 1) + 1):
            if args.run:
                take_run(args.run, f['font']['x'])
            try:
                summary = summarize(args.run or args.raw, films, repos, f)
                break
            except NotTheRun as e:
                print(f'run {attempt}: not films.json\'s run: {e}', file=sys.stderr)
        else:
            sys.exit('no run was films.json\'s; record it again with whole/record_films.py, or try again')
        if RUN.exists():
            summary['exercises'] = json.loads(RUN.read_text(encoding='utf-8')).get('exercises')
        RUN.write_text(json.dumps(summary, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
        print(f'wrote {RUN} and the pictures in {OUT}')
    run = json.loads(RUN.read_text(encoding='utf-8'))
    if args.exercises:
        run['exercises'] = exercises(f)
        RUN.write_text(json.dumps(run, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
        print(f'wrote the exercises\' output into {RUN}')
    if run['end'] != films['end'] or run['swaps'] != films['swaps']:
        sys.exit(f'run.json ({run["end"]:,} instructions) is not films.json\'s run ({films["end"]:,}): record.py --run DIR')
    out = {
        'title': '画面：読むコードと、追う 1 回',
        'sources': sources(repos, '', 'runtime/MyEmulator', 'system/MyOS', 'toolchain/MyLangCompiler'),
        'code': cut(EXCERPTS, repos),
        'facts': f,
        'films': {k: films[k] for k in ('date', 'sources', 'end', 'bands', 'irqs', 'swaps', 'seats', 'threads', 'typed', 'title_text', 'window', 'timer_interval_us')},
        'tick': {k: films['tick'][k] for k in ('at', 'switch', 'from', 'to')},
        'run': run,
    }
    OUT.mkdir(exist_ok=True)
    (OUT / 'chapter.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    painted = ', '.join(f"{fr['ins']:,}" for fr in run['frames'])
    print(f"wrote {OUT / 'chapter.json'}: {len(out['code'])} excerpts, the two frames painted in {painted} instructions")


if __name__ == '__main__':
    main()
