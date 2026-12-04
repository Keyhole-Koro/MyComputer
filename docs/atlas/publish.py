#!/usr/bin/env python3
"""Publishes the document map as the last commit has it (make atlas-publish).

`make atlas` builds what is in the working tree, so a page another session is still writing, or a change not
committed yet, would go out with it, and the bar above each page would say "+ changes". This builds the map
from HEAD instead: the root at HEAD in a worktree of its own, each submodule at the commit HEAD pins (git
archive, so nothing of the checkouts' own changes), and MyAtlas from that copy too. `artifact publish` then
sends it as the set (artifact-set.json), and each page says the commit it was made from.

    python3 docs/atlas/publish.py [--prune] [--url <the map's url>] [--build-only]

Without --url the CLI finds the set by its name in the project named after this repository. --prune moves the
set's pages this build no longer makes to the trash (artifact 0.7.0 or later); a page whose key a later build
makes again comes back at its URL. ARTIFACT names the CLI (default: artifact).
"""
import argparse
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / 'build' / 'atlas-publish'
SRC = WORK / 'src'
OUT = WORK / 'out'


def git(*args, cwd=ROOT, **kw):
    return subprocess.run(['git', '-C', str(cwd), *args], check=True, **kw)


def out_of(*args, cwd=ROOT):
    return git(*args, cwd=cwd, capture_output=True, text=True).stdout.strip()


def drop_worktree():
    """The worktree of an earlier run, if one was left behind."""
    listed = out_of('worktree', 'list', '--porcelain')
    if f'worktree {SRC}' in listed.splitlines():
        git('worktree', 'remove', '--force', str(SRC))
    git('worktree', 'prune')


def submodules(head):
    """(path, commit) of each submodule HEAD pins."""
    out = []
    for line in out_of('ls-tree', '-r', head).splitlines():
        meta, path = line.split('\t', 1)
        _mode, kind, sha = meta.split()
        if kind == 'commit':
            out.append((path, sha))
    return out


def export(path, sha):
    """The submodule at path, as the commit sha has it, into the worktree. False when this checkout lacks it."""
    repo = ROOT / path
    if not (repo / '.git').exists():
        print(f'  {path}: no checkout here, left out', file=sys.stderr)
        return False
    archive = subprocess.run(['git', '-C', str(repo), 'archive', '--format=tar', sha], capture_output=True)
    if archive.returncode != 0:
        print(f'  {path}: {sha[:7]} is not in its checkout ({archive.stderr.decode().strip()}), left out', file=sys.stderr)
        return False
    target = SRC / path
    target.mkdir(parents=True, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(archive.stdout)) as tar:
        tar.extractall(target, filter='tar')  # the repository's own commits; their links may point at each other
    return True


def build(head):
    """build/atlas-publish/out: the map, its films and pages, and artifact-set.json, as HEAD has them."""
    if WORK.exists():
        drop_worktree()
        shutil.rmtree(WORK)
    WORK.mkdir(parents=True)
    git('worktree', 'add', '--quiet', '--detach', str(SRC), head)
    try:
        pinned = submodules(head)
        left_out = [path for path, sha in pinned if not export(path, sha)]
        # The MyAtlas this commit pins, not the one in the working tree, writes the pages.
        made = subprocess.run([sys.executable, str(SRC / 'tools' / 'MyAtlas' / 'myatlas.py'), '--root', str(SRC),
                               'build', str(OUT / 'index.html')])
        if made.returncode != 0:
            if left_out:
                print(f'left out: {", ".join(left_out)}', file=sys.stderr)
            sys.exit(made.returncode)
    finally:
        drop_worktree()
    sets = json.loads((OUT / 'artifact-set.json').read_text(encoding='utf-8'))
    source = sets.get('source', {})
    if source.get('dirty') or not head.startswith(source.get('commit', '-')):
        sys.exit(f'the set says it was made from {source}, not from {head[:7]} as committed')
    print(f'built {len(sets["pages"])} pages from {source.get("repo")} {source["commit"]} ({source.get("generator")}) in {OUT.relative_to(ROOT)}', flush=True)
    return sets


def main():
    parser = argparse.ArgumentParser(description='Publish the document map as HEAD has it.')
    parser.add_argument('--prune', action='store_true', help="move the set's pages this build no longer makes to the trash")
    parser.add_argument('--url', help="the map's URL, to take that page as the set's top page")
    parser.add_argument('--build-only', action='store_true', help='build into build/atlas-publish/out, do not publish')
    args = parser.parse_args()
    head = out_of('rev-parse', 'HEAD')
    build(head)
    if args.build_only:
        return 0
    command = [os.environ.get('ARTIFACT', 'artifact'), 'publish', str(OUT)]
    if args.url:
        command += ['--url', args.url]
    if args.prune:
        command.append('--prune')
    # From the root, so a set the CLI has not seen goes into the project named after this repository.
    return subprocess.run(command, cwd=ROOT).returncode


if __name__ == '__main__':
    sys.exit(main())
