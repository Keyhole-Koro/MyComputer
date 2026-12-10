"""第 9 章の「やってみる」: x を Editor に打ち、描き直した四角（傷）を機械の RAM から読み、画面を撮る。

    python3 docs/atlas/pages/learn-screen/screen.py               # x を打つ。2 枚の傷と、色が変わった画素
    python3 docs/atlas/pages/learn-screen/screen.py --shadow 24   # 窓の影の大きさ（theme.SHADOW_SIZE）を 24 にして同じことをする
    python3 docs/atlas/pages/learn-screen/screen.py --profile     # その 1 回のプロファイルも書く（myprofiler annotate で読む）

It boots the built system from a copy of build/disk.img, raises the Editor, clicks its text and types x, the way the
course's recordings do. After each frame reaches the screen it reads dom.g_frame (the damaged rectangles the frame
painted) from the kernel's RAM with the emulator's memory.read, which runs nothing; a trace of
compositor.present_frame and dom_render.paint_desktop says how many rectangles each frame painted and how many
instructions the painting took (on the compositor's thread, without the interrupts); the screenshots say which
pixels changed.

--shadow N changes one word of the kernel image in the copy of the disk: theme_SHADOW_SIZE, whose address
build/kernel_linked.mbin.map gives. The firmware loads the image from block KERNEL_BLOCK as it is, and the code reads
the word each time it draws a window or works out a window's extent, so the shadow and the damage change together.
The build's own files are only read. Everything it writes is under build/course-sandbox/learn-screen/. Needs
`make build` first. About 15 seconds.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
WORK = ROOT / 'build' / 'course-sandbox' / 'learn-screen'
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
sys.path.insert(0, str(ROOT / 'system' / 'MyOS' / 'tests'))
sys.dont_write_bytecode = True


def symbols(path):
    out = {}
    for line in path.read_text(encoding='utf-8').splitlines():
        if line.startswith('0x'):
            address, _, name = line.partition(' ')
            out[name.split('-[')[0]] = int(address, 16)
    return out


def firmware_number(name):
    """A number the firmware's source gives (where it loads the kernel from)."""
    text = (ROOT / 'system' / 'MyFirmware' / 'src' / 'fw' / 'main.unsafe.mln').read_text(encoding='utf-8')
    return int(re.search(rf'i32 {name} = (0x[0-9A-Fa-f]+|\d+);', text).group(1), 0)


def patch_shadow(disk, kernel_map, size):
    """Writes `size` into theme_SHADOW_SIZE in the kernel image on the disk copy; returns the value it replaced."""
    address = symbols(kernel_map)['theme_SHADOW_SIZE']
    at = firmware_number('KERNEL_BLOCK') * firmware_number('BLOCK_BYTES') + address - firmware_number('KERNEL_BASE')
    with open(disk, 'r+b') as f:
        f.seek(at)
        old = int.from_bytes(f.read(4), 'big')      # the machine keeps words big-endian
        f.seek(at)
        f.write(size.to_bytes(4, 'big'))
    return address, at, old


def changed(pictures, a, b):
    count, box = 0, None
    for y in range(a.height):
        ra, rb = a.rows[y], b.rows[y]
        if ra == rb:
            continue
        for x in range(a.width):
            if ra[x * 3:x * 3 + 3] != rb[x * 3:x * 3 + 3]:
                count += 1
                box = [x, y, x, y] if box is None else [min(box[0], x), min(box[1], y), max(box[2], x), max(box[3], y)]
    return count, box


def paints(doc, kernel):
    """For each compositor.present_frame: where it began, how many paint_desktop calls (one per damaged rectangle) it
    made, and its instructions on the compositor's thread outside interrupts."""
    start = doc['started']['retired']
    frame_pc, desk_pc = kernel.find('compositor.present_frame').pc, kernel.find('dom_render.paint_desktop').pc
    out, depth, cur, last, inside = [], {}, doc['events'][0]['thread'], start, False
    for e in doc['events']:
        if cur == 0 and inside and depth.get(0, 0) == 0:
            out[-1]['instructions'] += e['retired'] - last
        last, kind = e['retired'], e['kind']
        if kind == 'switch':
            cur = e['thread']
        elif kind == 'irq':
            depth[e['thread']] = depth.get(e['thread'], 0) + 1
        elif kind == 'iret':
            depth[e['thread']] = depth.get(e['thread'], 0) - 1
        elif kind == 'swap' and out:
            out[-1]['swap'] = e['retired'] - start
        elif kind in ('enter', 'exit') and e['space'] == 0 and e['thread'] == 0:
            if e['pc'] == frame_pc:
                inside = kind == 'enter'
                if inside:
                    out.append({'at': e['retired'] - start, 'rects': 0, 'instructions': 0})
            elif e['pc'] == desk_pc and kind == 'enter' and inside:
                out[-1]['rects'] += 1
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--shadow', type=int, metavar='N', help='the shadow size to write into the copy (the source says 12)')
    ap.add_argument('--profile', action='store_true', help='also write the profile of the key (profile.json)')
    args = ap.parse_args()
    from myprofiler import pictures, session, trace
    from mydomtester import MyOS, expect
    work = WORK / (f'shadow-{args.shadow}' if args.shadow is not None else 'shot')
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    trace.copy_build(ROOT / 'build', work)
    print(f'写し: {work.relative_to(ROOT)}（ディスクは build/disk.img の写し）')
    if args.shadow is not None:
        address, at, old = patch_shadow(work / 'disk.img', work / 'kernel_linked.mbin.map', args.shadow)
        print(f'theme_SHADOW_SIZE（{address:#010x}、ディスクの {at:,} バイト目）: {old} → {args.shadow}')
    programs = trace.load_programs(work)
    kernel = programs['kernel']
    g_frame = symbols(work / 'kernel_linked.mbin.map')['g_frame']
    # the profiler feeds the trace, and tells threads apart by the kernel's current-slot word
    flags = [*session.emulator_arguments(work, work / 'profile-exit.json'), '--timer-interval', str(trace.TIMER_INTERVAL_US)]
    frames = work / 'frames'
    frames.mkdir()
    kept = []
    with MyOS.launch(work / 'firmware_linked.mbin', disk=work / 'disk.img', myemu_path=ROOT / 'runtime/MyEmulator/target/release/myemu', extra_args=flags) as os:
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
        os._request('screen.screenshot', {'path': str(frames / 'before.png')})
        if args.profile:
            os._request('profile.reset', {})
        watch = [{'pc': kernel.find(name).pc, 'space': 0} for name in ('compositor.present_frame', 'dom_render.paint_desktop')]
        screen = pictures.read(frames / 'before.png')
        # the trace keeps the whole screen as each frame showed it (frames/frame-0.png, ...)
        os._request('trace.start', {'watch': watch, 'interrupts': True,
                                    'frames': {'x': 0, 'y': 0, 'width': screen.width, 'height': screen.height}})
        seen = os._request('input.key.type', {'text': 'x'})['frame']
        kept.append((seen, os._request('memory.read', {'address': g_frame, 'length': 128})['hex']))
        print('x を打った。')
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline and len(kept) < 2:
            seen = os._request('screen.next_frame', {}, timeout=30)['frame']
            if seen != kept[-1][0]:
                kept.append((seen, os._request('memory.read', {'address': g_frame, 'length': 128})['hex']))
        os._request('trace.stop', {})
        os._request('trace.write', {'path': str(work / 'trace.json'), 'frames': str(frames)}, timeout=60)
        if args.profile:
            os._request('profile.write', {'path': str(work / 'profile.json')})
    doc = json.loads((work / 'trace.json').read_text(encoding='utf-8'))
    painted = paints(doc, kernel)
    # the trace's frame-N.png are the pictures at each swap; screen.screenshot shows the same front buffer
    previous = screen
    for k, (n, hexed) in enumerate(kept):
        if k >= len(painted):
            break
        p = painted[k]
        raw = bytes.fromhex(hexed)
        words = [int.from_bytes(raw[i:i + 4], 'big', signed=True) for i in range(0, len(raw), 4)]
        rects = '、'.join(f'({words[4 * i]}, {words[4 * i + 1]})-({words[4 * i + 2]}, {words[4 * i + 3]})' for i in range(p['rects']))
        picture = pictures.read(frames / f'frame-{k}.png')
        count, box = changed(pictures, previous, picture)
        where = f'、({box[0]}, {box[1]})-({box[2]}, {box[3]}) の中' if box else ''
        print(f'{k + 1} 枚目: {p.get("swap", 0):,} 命令目に画面へ。傷 {p["rects"]} つ: {rects}。描くのに {p["instructions"]:,} 命令。'
              f'色が変わった画素 {count:,}{where}。')
        previous = picture
    print(f'画面: {frames.relative_to(ROOT)}/before.png、frame-0.png、frame-1.png')
    if args.profile:
        print(f'プロファイル: {(work / "profile.json").relative_to(ROOT)}')
    plain = WORK / 'shot' / 'frames' / 'before.png'
    if args.shadow is not None and plain.exists():
        # the same desktop before the key, with the source's shadow and with this one: the pixels that differ, in white
        a = pictures.read(plain)
        count, box = changed(pictures, a, screen)
        mask = [bytes(255 if ra[i:i + 3] != rb[i:i + 3] else 0 for i in range(0, len(ra), 3) for _ in range(3))
                for ra, rb in zip(a.rows, screen.rows)]
        pictures.write(pictures.Picture(a.width, a.height, mask), work / 'diff.png')
        where = f'、({box[0]}, {box[1]})-({box[2]}, {box[3]}) の中' if box else ''
        print(f'{plain.parent.parent.relative_to(ROOT)} の打つ前の画面と比べて、色が違う画素 {count:,}{where}（白: {(work / "diff.png").relative_to(ROOT)}）')


if __name__ == '__main__':
    main()
