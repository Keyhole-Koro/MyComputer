"""Builds chapter pages alone, as the map's build would, without the rest of the map (so a page another session is
still writing cannot stop it): python3 docs/atlas/pages/_course/preview.py learn-memory [learn-cpu …] [--out DIR]

Writes DIR/<name>.html (default build/course-preview/). Links to the map and to the other pages only work in the
published set; the page itself, its data and its figures are the same.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / 'tools' / 'MyAtlas'))
from myatlas.pages import FILES, INCLUDE, page, shared, title_of  # noqa: E402
from myatlas.project import Project  # noqa: E402


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('names', nargs='+', help='page folders under docs/atlas/pages')
    ap.add_argument('--out', type=Path, default=ROOT / 'build' / 'course-preview')
    args = ap.parse_args()
    project = Project(ROOT, None)
    args.out.mkdir(parents=True, exist_ok=True)
    bad = 0
    for name in args.names:
        folder = project.pages / name
        missing = [f for f in FILES if not (folder / f).is_file()]
        if missing or not title_of(folder):
            print(f'{name}: needs page.html with a <title> and page.js', file=sys.stderr)
            bad += 1
            continue
        lost = [n for f in FILES for n in INCLUDE.findall((folder / f).read_text(encoding='utf-8')) if not shared(project, n)]
        if lost:
            print(f'{name}: includes what is not there: {", ".join(lost)}', file=sys.stderr)
            bad += 1
            continue
        out = args.out / f'{name}.html'
        out.write_text(page(project, {'title': 'MyComputer 文書マップ'}, folder, '../index.html'), encoding='utf-8')
        print(f'wrote {out} ({title_of(folder)})')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
