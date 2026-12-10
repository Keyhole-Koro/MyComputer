"""The code a chapter quotes, cut from the commits the root pins: what every chapter's record.py shares.

The code is read with git show at the commit the root pins (never the working tree), and cut by what the lines say
rather than by line numbers, so an excerpt follows the code when it moves:

    ('fn', signature)                 from the line with the signature to its closing brace
    ('label', name)                   an assembly label to the line before the next label
    ('lines', first, last[, extra])   from the line containing first to the line containing last, plus extra lines
    ('nth', n, spec)                  the same, starting the search after the n-th line containing spec[1]

A marker that no longer matches stops the recorder (the code moved: update the chapter's EXCERPTS). Each excerpt
keeps its line numbers and a link to the file on GitHub at that commit.

    import sys; sys.path.insert(0, str(HERE.parent / '_course')); from excerpts import pins, cut, show
    repos = pins(); code = cut(EXCERPTS, repos)
"""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
LABEL = re.compile(r'^[A-Za-z_.$][\w.$]*:\s*(;.*)?$')


def git(repo, *args):
    return subprocess.run(['git', '-C', str(repo), *args], check=True, capture_output=True, text=True).stdout


def github(url):
    m = re.search(r'github\.com[:/]([^/]+)/([^/.]+?)(?:\.git)?$', url.strip())
    return f'https://github.com/{m.group(1)}/{m.group(2)}' if m else None


def pins():
    """Each repository: the commit the root pins ('' is the root at HEAD) and its address on GitHub."""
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


def show(repos, repo, path):
    """The file as the pinned commit has it."""
    return git(ROOT / repo, 'show', f'{repos[repo][0]}:{path}')


def find(lines, marker, start=0, where=''):
    for n in range(start, len(lines)):
        if marker in lines[n]:
            return n
    sys.exit(f'{where}: no line says {marker!r} (the code moved; update EXCERPTS)')


def piece(lines, spec, where, start=0):
    kind = spec[0]
    if kind == 'nth':
        _, n, inner = spec
        at = -1
        for _ in range(n):
            at = find(lines, inner[1], at + 1, where)
        return piece(lines, inner, where, at)
    if kind == 'fn':
        a = find(lines, spec[1], start, where)
        depth, seen = 0, False
        for b in range(a, len(lines)):
            depth += lines[b].count('{') - lines[b].count('}')
            seen = seen or '{' in lines[b]
            if seen and depth <= 0:
                return a, b
        sys.exit(f'{where}: {spec[1]!r} never closes')
    if kind == 'label':
        a = find(lines, f'{spec[1]}:', start, where)
        b = a + 1
        while b < len(lines) and not LABEL.match(lines[b]):
            b += 1
        b -= 1
        while b > a and not lines[b].strip():
            b -= 1
        return a, b
    if kind == 'lines':
        a = find(lines, spec[1], start, where)
        b = find(lines, spec[2], a + (0 if spec[1] == spec[2] else 1), where)
        return a, b + (spec[3] if len(spec) > 3 else 0)
    sys.exit(f'{where}: no such piece {kind!r}')


def cut(excerpts, repos=None):
    """{id: (repository, file, [pieces], language)} → {id: {repo, path, lang, pieces: [{start, lines}], sha, url}}."""
    repos = repos or pins()
    out = {}
    for key, (repo, path, specs, lang) in excerpts.items():
        sha, url = repos[repo]
        lines = show(repos, repo, path).split('\n')
        pieces = []
        for spec in specs:
            a, b = piece(lines, spec, f'{repo or "MyComputer"}/{path}')
            pieces.append({'start': a + 1, 'lines': lines[a:b + 1]})
        first, last = pieces[0]['start'], pieces[-1]['start'] + len(pieces[-1]['lines']) - 1
        out[key] = {'repo': repo, 'path': path, 'lang': lang, 'pieces': pieces, 'sha': sha[:7],
                    'url': f'{url}/blob/{sha}/{path}#L{first}-L{last}' if url else None}
    return out


def sources(repos, *names):
    """{'MyComputer' or the repository's last name: short commit} for the repositories named ('' is the root)."""
    return {(k.split('/')[-1] if k else 'MyComputer'): repos[k][0][:7] for k in names if k in repos}
