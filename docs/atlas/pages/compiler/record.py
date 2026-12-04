"""Records how one MyLang function becomes machine code, from the stages the build keeps (data/compiler.json).

The function is `main` of system/MyOS/user/apps/count.mln, the count program. Every stage is read from what the
build left behind; nothing in build/ is rebuilt and no emulator runs:

  the source            system/MyOS/user/apps/count.mln
  mlc's tokens          build/user/obj/count/system/MyOS/user/apps/count_tokens.txt
  mlc's tree            .../count_ast.txt
  mlc's assembly        .../count.masm (with the .func / .loc / .cost lines --line-info writes)
  myas's reading of it  .../count_asm.txt (its tokens, then one parsed line per word it encodes)
  myas's words          .../count.mbin (the text before linking)
  the linked program    build/user/count.mbin, with its symbol map (.map) and line table (.lines)
  the instruction set   toolchain/MyAssembler/src/instructions.c (opcodes and register numbers)

Each token is found in the source, so it has a line and a column. Each line of the tree is matched to the tokens
it was parsed from, walking the tree in source order and taking the tokens one after another: every token of the
function has to be taken by exactly one node, so a tree that does not fit its tokens stops the recorder. Each
instruction of the assembly is given to the node it was generated for by following the order in which mlc writes
the code of each kind of node (the comments mlc writes, `; load local 'i'` and the like, are checked on the way);
an assembly that does not follow that order stops the recorder too. Each word is decoded with the encoding of
toolchain/MyAssembler/src/codeGen.c and checked against the assembly line it came from.

Two checks go with the data: today's mlc compiles the source again into a temporary folder (nothing is written in
build/), to say whether the build's tokens, tree and assembly are what it writes now; and the library's call
statements without a module name are looked up in its assembly, to say whether each has a .loc line.
"""
from __future__ import annotations

import argparse
import datetime
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.insert(0, str(ROOT / 'tools' / 'MyProfiler'))
from myprofiler import trace  # noqa: E402

APP = 'count'
SOURCE = 'system/MyOS/user/apps/count.mln'
FUNCTION = 'app_main'
TOOLCHAIN = ('toolchain/MyLangCompiler', 'toolchain/MyAssembler', 'toolchain/MyLinker')


class Stop(Exception):
    """The build's stages do not fit together the way this recorder reads them."""


# ---- the instruction set ----

def isa():
    """Opcodes and register numbers as the assembler defines them."""
    text = (ROOT / 'toolchain/MyAssembler/src/instructions.c').read_text(encoding='utf-8')
    ops = {int(code, 16): name for name, code in re.findall(r'\{"(\w+)",\s*(0x[0-9A-Fa-f]+)\}', text)}
    block = re.search(r'register_names\[\]\s*=\s*\{(.*?)\};', text, re.S).group(1)
    regs = re.findall(r'"(\w+)"', block)
    if not ops or not regs:
        raise Stop('instructions.c: no opcode table or register names')
    return ops, regs


def shape(text):
    """The operand shape myas reads from one assembly line (parser.c instrRegAppears), as a format name."""
    mnemonic, _, rest = text.partition(' ')
    args = [a.strip() for a in rest.split(',')] if rest.strip() else []
    reg = re.compile(r'^(r[0-7]|pc|sp|bp|sr|lr)$')
    num = re.compile(r'^-?(0x[0-9a-fA-F]+|\d+)$')
    if not args:
        return 'N'
    if len(args) == 1:
        return 'R' if reg.match(args[0]) else 'L'
    if reg.match(args[1]):
        return 'RR'
    if num.match(args[1]):
        return 'RI'
    return 'RL'


def decode(word, fmt, ops, regs):
    """The word's fields for its format: opcode 31..26, then registers at 25..21 and 20..16, an immediate in
    20..0 (21 bits) or an offset in 25..0 (26 bits), as codeGen.c encodes them."""
    op = word >> 26
    fields = [{'k': 'op', 'hi': 31, 'lo': 26, 'v': op, 'name': ops.get(op, '?')}]
    r1, r2 = (word >> 21) & 31, (word >> 16) & 31
    rn = lambda r: regs[r] if r < len(regs) else f'r{r}?'
    if fmt == 'RR':
        fields += [{'k': 'ra', 'hi': 25, 'lo': 21, 'v': r1, 'name': rn(r1)},
                   {'k': 'rb', 'hi': 20, 'lo': 16, 'v': r2, 'name': rn(r2)},
                   {'k': 'pad', 'hi': 15, 'lo': 0, 'v': word & 0xFFFF}]
    elif fmt in ('RI', 'RL'):
        imm = word & 0x1FFFFF
        fields += [{'k': 'ra', 'hi': 25, 'lo': 21, 'v': r1, 'name': rn(r1)},
                   {'k': 'imm', 'hi': 20, 'lo': 0, 'v': imm, 's': imm - (1 << 21) if imm & (1 << 20) else imm}]
    elif fmt == 'R':
        fields += [{'k': 'ra', 'hi': 25, 'lo': 21, 'v': r1, 'name': rn(r1)},
                   {'k': 'pad', 'hi': 20, 'lo': 0, 'v': word & 0x1FFFFF}]
    elif fmt == 'L':
        off = word & 0x3FFFFFF
        fields += [{'k': 'off', 'hi': 25, 'lo': 0, 'v': off, 's': off - (1 << 26) if off & (1 << 25) else off}]
    else:
        fields += [{'k': 'pad', 'hi': 25, 'lo': 0, 'v': word & 0x3FFFFFF}]
    return fields


# ---- the source and its tokens ----

def read_tokens(path):
    out = []
    for line in path.read_text(encoding='utf-8').split('\n'):
        m = re.match(r'^Token: kind=(\w+), value=(.*)$', line)
        if m:
            out.append({'kind': m.group(1), 'value': m.group(2)})
    return out


def place_tokens(tokens, source):
    """Finds each token in the source, in order, past white space and comments: its line, column and length."""
    at = 0
    starts = [0]
    for i, c in enumerate(source):
        if c == '\n':
            starts.append(i + 1)

    def line_col(pos):
        lo, hi = 0, len(starts) - 1
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if starts[mid] <= pos:
                lo = mid
            else:
                hi = mid - 1
        return lo + 1, pos - starts[lo]

    for t in tokens:
        while True:
            if at < len(source) and source[at].isspace():
                at += 1
            elif source.startswith('//', at):
                at = source.find('\n', at)
                at = len(source) if at < 0 else at
            elif source.startswith('/*', at):
                at = source.index('*/', at) + 2
            else:
                break
        if t['kind'] == 'EOT':
            t['line'], t['col'], t['len'] = None, None, 0
            continue
        if t['kind'] == 'STRING_LITERAL':
            if source[at] != '"':
                raise Stop(f'string token {t["value"]!r} is not at a quote in the source')
            end = at + 1
            while source[end] != '"':
                end += 2 if source[end] == '\\' else 1
            if source[at + 1:end] != t['value']:
                raise Stop(f'string token {t["value"]!r} does not match {source[at:end + 1]!r}')
            length = end + 1 - at
        else:
            if not source.startswith(t['value'], at):
                raise Stop(f'token {t["kind"]} {t["value"]!r} is not where the source goes on: {source[at:at + 20]!r}')
            length = len(t['value'])
        t['line'], t['col'] = line_col(at)
        t['len'] = length
        at += length
    return tokens


# ---- the tree ----

def read_tree(path, function):
    """The dump's lines under `Function: <function>`, as a tree by indentation."""
    lines = path.read_text(encoding='utf-8').split('\n')
    top = None
    for i, line in enumerate(lines):
        if re.match(r'^\s*Function:\s+' + re.escape(function) + r'\s*$', line):
            top = i
            break
    if top is None:
        raise Stop(f'{path.name}: no Function: {function}')
    depth0 = (len(lines[top]) - len(lines[top].lstrip(' '))) // 2
    nodes = []
    stack = []
    for line in lines[top:]:
        if not line.strip():
            continue
        depth = (len(line) - len(line.lstrip(' '))) // 2 - depth0
        if nodes and depth <= 0:
            break
        text = line.strip()
        node = {'id': len(nodes), 'd': depth, 'text': text, 'kids': []}
        while stack and stack[-1]['d'] >= depth:
            stack.pop()
        node['parent'] = stack[-1]['id'] if stack else None
        if stack:
            stack[-1]['kids'].append(node['id'])
        stack.append(node)
        nodes.append(node)
    # What each line is: a node the parser made, a field label a node prints, or a property of a node.
    for n in nodes:
        head, _, value = n['text'].partition(':')
        n['kind'] = head.strip()
        n['value'] = value.strip()
    for n in nodes:
        kids = [nodes[k] for k in n['kids']]
        if n['kind'] in ('pointers', 'refkind', 'modifiers', 'Name'):
            n['role'] = 'prop'
        elif n['kind'] == 'Init' or (n['kind'] == 'Type' and kids and kids[0]['kind'] == 'Type'):
            n['role'] = 'field'
        else:
            n['role'] = 'node'
    return nodes


def match_tree(nodes, tokens, first, last, source_name):
    """Gives each tree line the tokens it was parsed from: walks the tree in source order and takes the tokens
    first..last one after another. Every token is taken by exactly one line."""
    pos = [first]
    owner = {}

    def take(n, ok, what):
        t = tokens[pos[0]]
        if pos[0] > last or not ok(t):
            raise Stop(f'tree line {n["text"]!r} wants {what}, but the next token is {t["kind"]} {t["value"]!r} '
                       f'on line {t["line"]}')
        owner[pos[0]] = n['id']
        n.setdefault('own', []).append(pos[0])
        pos[0] += 1

    kind_is = lambda *ks: (lambda t: t['kind'] in ks)
    kids = lambda n: [nodes[k] for k in n['kids']]

    def walk(n):
        k, v = n['kind'], n['value']
        ch = kids(n)
        if k == 'Function':
            # `export i32 main()`: the tree keeps only the name; the rest of the head is the function's own.
            while tokens[pos[0]]['kind'] != 'L_BRACE':
                take(n, lambda t: True, 'its head')
            for c in ch:
                walk(c)
        elif k == 'Block':
            take(n, kind_is('L_BRACE'), '{')
            for c in ch:
                walk(c)
            take(n, kind_is('R_BRACE'), '}')
        elif k == 'VarDecl':
            fields = {c['kind']: c for c in ch}
            walk(fields['Type'])
            walk(fields['Name'])
            if 'Init' in fields:
                take(n, kind_is('ASSIGN'), '=')
                walk(fields['Init'])
            take(n, kind_is('SEMICOLON'), ';')
        elif n['role'] == 'field' or k == 'Type':
            for c in ch:
                walk(c)
        elif k in ('pointers', 'refkind', 'modifiers'):
            pass
        elif k == 'Name':
            take(n, lambda t: t['value'] == v, v)
        elif k == 'Identifier':
            take(n, lambda t: t['value'] == v, v)
        elif k == 'Number':
            take(n, lambda t: t['kind'] == 'NUMBER' and t['value'] == v, v)
        elif k == 'StringLiteral':
            take(n, lambda t: t['kind'] == 'STRING_LITERAL' and t['value'] == v.strip('"'), v)
        elif k == 'While':
            take(n, kind_is('WHILE'), 'while')
            take(n, kind_is('L_PARENTHESES'), '(')
            walk(ch[0])
            take(n, kind_is('R_PARENTHESES'), ')')
            walk(ch[1])
        elif k == 'ExprStmt':
            walk(ch[0])
            take(n, kind_is('SEMICOLON'), ';')
        elif k == 'Return':
            take(n, kind_is('RETURN'), 'return')
            for c in ch:
                walk(c)
            take(n, kind_is('SEMICOLON'), ';')
        elif k == 'Call':
            # `ulib.print` is one name to the tree: ulib_print.
            t = tokens[pos[0]]
            if t['value'] == v:
                take(n, kind_is('IDENTIFIER'), v)
            else:
                module = t['value']
                take(n, lambda t: v.startswith(t['value'] + '_'), v)
                take(n, kind_is('DOT'), '.')
                take(n, lambda t: module + '_' + t['value'] == v, v)
            take(n, kind_is('L_PARENTHESES'), '(')
            for i, c in enumerate(ch):
                if i:
                    take(n, kind_is('COMMA'), ',')
                walk(c)
            take(n, kind_is('R_PARENTHESES'), ')')
        elif k == 'Binary':
            walk(ch[0])
            take(n, kind_is(v), v)
            walk(ch[1])
        elif k == 'Assign':
            walk(ch[0])
            take(n, kind_is('ASSIGN'), '=')
            walk(ch[1])
        else:
            raise Stop(f'{source_name}: the recorder does not know the tree line {n["text"]!r}')

    walk(nodes[0])
    if pos[0] != last + 1:
        raise Stop(f'the tree took tokens up to {pos[0] - 1}, the function ends at {last}')
    return owner


# ---- the assembly ----

def read_masm(path, function):
    """The function's lines of mlc's assembly: from its label to the end of its text."""
    lines = path.read_text(encoding='utf-8').split('\n')
    start = lines.index(f'{function}:')
    out = []
    for raw in lines[start:]:
        text = raw.strip()
        if text in ('.data', '.text') or (out and re.match(r'^[A-Za-z_]\w*:$', raw) and not raw.startswith('b_L_')):
            break
        if not text:
            kind = 'blank'
        elif text.startswith(';'):
            kind = 'comment'
        elif text.startswith('.'):
            kind = 'dir'
        elif text.endswith(':'):
            kind = 'label'
        else:
            kind = 'instr'
            text = re.sub(r'\s+', ' ', text).replace(' ,', ',')
        out.append({'text': text, 'kind': kind})
    while out and out[-1]['kind'] == 'blank':
        out.pop()
    # A blank line before a comment is how mlc spaces its groups; keep the comments, drop the blanks.
    return [m for m in out if m['kind'] != 'blank']


def read_data(path):
    """The labels of mlc's .data part: sv_N is a str (pointer, length), s_N its bytes."""
    lines = path.read_text(encoding='utf-8').split('\n')
    out, label = {}, None
    for raw in lines[lines.index('.data'):]:
        text = raw.strip()
        if re.match(r'^\w+:$', text):
            label = text[:-1]
        elif text.startswith('.word') and label:
            out[label] = {'word': [w.strip() for w in text[5:].split(',')]}
        elif text.startswith('.byte') and label:
            out[label] = {'bytes': [int(b, 16) for b in text[5:].split(',')]}
    return out


def read_program(path):
    """myas's parsed lines: one per word, in order, under the labels they follow."""
    text = path.read_text(encoding='utf-8')
    part = text[text.index('\nProgram:\n') + len('\nProgram:\n'):]
    out = []
    for line in part.split('\n'):
        m = re.match(r'^\s+- (.*?)(\s+\[fixup\])?$', line)
        if m:
            out.append({'text': re.sub(r'\s+', ' ', m.group(1)).replace(' ,', ','), 'fixup': bool(m.group(2))})
    return out


def own_instructions(masm, nodes):
    """Gives each assembly line to the tree node it was generated for, following the order in which mlc writes the
    code of each kind of node in this function. Comments and labels go to the node of the code they head."""
    instrs = [i for i, m in enumerate(masm) if m['kind'] in ('instr', 'label')]
    pos = [0]
    kids = lambda n: [nodes[k] for k in n['kids'] if nodes[k]['role'] != 'prop']

    def take(owner, pattern, what=None):
        if pos[0] >= len(instrs):
            raise Stop(f'the assembly ended where {owner["text"]!r} wants {pattern}')
        i = instrs[pos[0]]
        if not re.fullmatch(pattern, masm[i]['text']):
            raise Stop(f'{owner["text"]!r} wants {pattern!r}, but the assembly has {masm[i]["text"]!r}')
        masm[i]['owner'] = owner['id']
        if what:
            masm[i]['what'] = what
        pos[0] += 1
        return masm[i]['text']

    def comment_before(pattern):
        """The comment mlc wrote above the next instruction has to say this."""
        i = instrs[pos[0]]
        j = i - 1
        while j >= 0 and masm[j]['kind'] == 'dir':
            j -= 1
        if j < 0 or masm[j]['kind'] != 'comment' or not re.search(pattern, masm[j]['text']):
            raise Stop(f'expected a comment {pattern!r} above {masm[i]["text"]!r}')

    def unwrap(n):
        while n['role'] == 'field' or n['kind'] == 'Type':
            n = kids(n)[0]
        return n

    def local(n, name, verb):
        comment_before(rf"{verb} '{re.escape(name)}'")
        take(n, r'mov (r\d), bp', 'addr')
        take(n, r'addis (r\d), -\d+', 'addr')

    def expr(n):
        n = unwrap(n)
        k, v = n['kind'], n['value']
        if k == 'Number':
            comment_before(rf'load constant {re.escape(v)}\b')
            take(n, rf'movi r\d, {re.escape(v)}')
        elif k == 'Identifier':
            local(n, v, 'load local')
            take(n, r'load r\d, r\d')
        elif k == 'StringLiteral':
            take(n, r'movi r\d, sv_\d+')
        elif k == 'Binary' and v == 'ADD':
            left, right = kids(n)
            expr(left)
            take(n, r'push r\d')
            expr(right)
            take(n, r'pop r\d')
            comment_before(r'addition')
            take(n, r'add r\d, r\d')
        elif k == 'Call':
            for a in kids(n):
                expr(a)
                take(n, r'push r\d', 'arg')
                take(n, r'pop r[5-7]', 'arg')
            take(n, rf'call {re.escape(v)}')
        elif k == 'Assign':
            target, value = kids(n)
            expr(value)
            take(n, r'push r\d')
            local(unwrap(target), unwrap(target)['value'], 'address of')
            take(n, r'pop r\d')
            take(n, r'store r\d, r\d')
        else:
            raise Stop(f'the recorder does not know how mlc writes {n["text"]!r}')

    def cond(w, b):
        left, right = kids(b)
        expr(left)
        take(b, r'push r\d')
        expr(right)
        take(b, r'pop r\d')
        take(b, r'cmp r\d, r\d')
        take(w, r'j(g|l|z|nz|a|b) b_L_while_\w+')
        take(w, r'jmp b_L_while_\w+')

    def stmt(s):
        k = s['kind']
        if k == 'VarDecl':
            fields = {c['kind']: c for c in kids(s)}
            name = next(nodes[c]['value'] for c in s['kids'] if nodes[c]['kind'] == 'Name')
            expr(fields['Init'])
            comment_before(rf"store r\d to var '{re.escape(name)}'")
            take(s, r'mov (r\d), bp', 'addr')
            take(s, r'addis (r\d), -\d+', 'addr')
            take(s, r'store r\d, r\d')
        elif k == 'While':
            c, body = kids(s)
            take(s, r'b_L_while_cond_\d+:')
            cond(s, unwrap(c))
            take(s, r'b_L_while_body_\d+:')
            block(body)
            take(s, r'jmp b_L_while_cond_\d+')
            take(s, r'b_L_while_end_\d+:')
        elif k == 'ExprStmt':
            expr(kids(s)[0])
        elif k == 'Return':
            for c in kids(s):
                expr(c)
            take(s, r'push r1')
            take(s, r'pop r1')
            comment_before(r'return')
            take(s, r'jmp b_L_ret_\d+')
        else:
            raise Stop(f'the recorder does not know how mlc writes the statement {s["text"]!r}')

    def block(b):
        for s in kids(b):
            stmt(s)

    fn = nodes[0]
    take(fn, rf'{re.escape(fn["value"])}:')
    take(fn, r'push lr')
    take(fn, r'push bp')
    take(fn, r'mov bp, sp')
    take(fn, r'addis sp, -\d+')
    block(kids(fn)[0])
    take(fn, r'b_L_ret_\d+:')
    take(fn, r'mov sp, bp')
    take(fn, r'pop bp')
    take(fn, r'pop lr')
    take(fn, r'mov pc, lr')
    if pos[0] != len(instrs):
        raise Stop(f'{len(instrs) - pos[0]} assembly lines are left over after the function')
    # A comment or a directive goes with the code below it.
    nxt = None
    for m in reversed(masm):
        if 'owner' in m:
            nxt = m['owner']
        elif nxt is not None:
            m['owner'] = nxt


# ---- the linked program ----

def read_map(path):
    out = {}
    for line in path.read_text(encoding='utf-8').split('\n'):
        if line.startswith('0x'):
            addr, _, name = line.partition(' ')
            out[int(addr, 16)] = name
    return out


def read_lines(path):
    files, funcs, lines = {}, [], []
    for line in path.read_text(encoding='utf-8').split('\n'):
        parts = line.split(' ')
        if parts[0] == 'file':
            files[parts[1]] = trace.relative(' '.join(parts[2:]))
        elif parts[0] == 'func':
            funcs.append({'a': int(parts[1], 16), 'file': files[parts[2]], 'name': parts[3]})
        elif parts[0] == 'line':
            lines.append({'a': int(parts[1], 16), 'file': files[parts[2]], 'line': int(parts[3]), 'cost': parts[4]})
    return funcs, lines


def text_words(image):
    data = image.read_bytes()
    if data[:4] != b'MBIN':
        raise Stop(f'{image.name} has no MBIN header')
    entry, offset, size = (int.from_bytes(data[at:at + 4], 'big') for at in (8, 12, 16))
    base = entry & ~0xFFF
    return base, data[offset:offset + size]


def word_at(text, base, addr):
    return int.from_bytes(text[addr - base:addr - base + 4], 'big')


def same_as_today(files):
    """Compiles the source again with today's mlc into a temporary folder: are the build's tokens, tree and
    assembly what it writes now? None when there is no mlc to ask."""
    mlc = ROOT / 'toolchain/MyLangCompiler/mlc'
    if not mlc.exists():
        return None
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / 'unit.masm'
        run = subprocess.run([str(mlc), '--line-info', str(files['source']), str(out)], cwd=ROOT,
                             capture_output=True, text=True)
        if run.returncode != 0:
            return False
        norm = lambda text: text.replace(str(ROOT) + '/', '')
        pairs = [(out, files['masm']), (Path(tmp) / 'unit_tokens.txt', files['tokens']),
                 (Path(tmp) / 'unit_ast.txt', files['tree'])]
        return all(a.exists() and norm(a.read_text(encoding='utf-8')) == norm(b.read_text(encoding='utf-8'))
                   for a, b in pairs)


def plain_call_locs(build):
    """For the library count calls: which of its call statements without a module name (`print(s);`) have a
    .loc line in mlc's assembly. Shows whether a missing .loc is about the module name."""
    source = ROOT / 'system/MyOS/user/lib/ulib.unsafe.mln'
    masm = build / 'user/obj' / APP / 'system/MyOS/user/lib/ulib.unsafe.masm'
    if not source.exists() or not masm.exists():
        return None
    locs = {int(n) for n in re.findall(r'^\s*\.loc (\d+)$', masm.read_text(encoding='utf-8'), re.M)}
    lines = [i + 1 for i, l in enumerate(source.read_text(encoding='utf-8').split('\n'))
             if re.fullmatch(r'\s*[a-z_]\w*\(.*\);\s*', l)]
    return {'file': trace.relative(str(source)), 'lines': lines, 'withLoc': [l for l in lines if l in locs]}


def record(args):
    build = args.build.resolve()
    obj = build / 'user' / 'obj' / APP / Path(SOURCE).parent
    stem = Path(SOURCE).stem
    files = {
        'source': ROOT / SOURCE,
        'tokens': obj / f'{stem}_tokens.txt',
        'tree': obj / f'{stem}_ast.txt',
        'masm': obj / f'{stem}.masm',
        'myas': obj / f'{stem}_asm.txt',
        'object': obj / f'{stem}.mbin',
        'linked': build / 'user' / f'{APP}.mbin',
        'map': build / 'user' / f'{APP}.mbin.map',
        'lines': build / 'user' / f'{APP}.mbin.lines',
    }
    for k, p in files.items():
        if not p.exists():
            raise Stop(f'{p} is missing ({k}); build the system first')
    mtimes = {k: datetime.datetime.fromtimestamp(p.stat().st_mtime).astimezone().isoformat(timespec='seconds')
              for k, p in files.items()}
    src_time = files['source'].stat().st_mtime
    stale = [k for k in ('tokens', 'tree', 'masm', 'myas', 'object', 'linked') if files[k].stat().st_mtime < src_time]
    if stale and not args.allow_stale:
        raise Stop(f'older than {SOURCE}: {", ".join(stale)}; build again (or --allow-stale)')
    if files['linked'].stat().st_mtime < files['object'].stat().st_mtime:
        stale.append('linked')

    ops, regs = isa()
    source = files['source'].read_text(encoding='utf-8')
    tokens = place_tokens(read_tokens(files['tokens']), source)
    nodes = read_tree(files['tree'], FUNCTION)

    # The function's tokens: from the start of its head to the brace that closes it.
    name = FUNCTION.split('_', 1)[1] if FUNCTION.startswith('app_') else FUNCTION
    at = next(i for i, t in enumerate(tokens) if t['kind'] == 'IDENTIFIER' and t['value'] == name
              and i + 1 < len(tokens) and tokens[i + 1]['kind'] == 'L_PARENTHESES')
    first = at
    while first > 0 and tokens[first - 1]['line'] == tokens[at]['line'] and tokens[first - 1]['kind'] != 'SEMICOLON':
        first -= 1
    depth, last = 0, None
    for i in range(at, len(tokens)):
        if tokens[i]['kind'] == 'L_BRACE':
            depth += 1
        elif tokens[i]['kind'] == 'R_BRACE':
            depth -= 1
            if depth == 0:
                last = i
                break
    match_tree(nodes, tokens, first, last, SOURCE)

    masm = read_masm(files['masm'], FUNCTION)
    own_instructions(masm, nodes)
    data_labels = read_data(files['masm'])

    # Words: each instruction line of the assembly is one parsed line of myas, or two for `movi rX, label`.
    program = read_program(files['myas'])
    obj_bytes = files['object'].read_bytes()
    base, text = text_words(files['linked'])
    symbols = read_map(files['map'])
    by_name = {}
    for a, s in symbols.items():
        by_name.setdefault(s.split('-[')[0], a)
    start = by_name[FUNCTION]
    funcs, line_table = read_lines(files['lines'])
    text_end = int(re.search(r'text: 0x\w+ \.\. (0x\w+)', files['map'].read_text()).group(1), 16)
    ends = sorted(a for a in symbols if base <= a < text_end) + [text_end]
    end = next(a for a in ends if a > start)
    words = []
    p = 0
    for mi, m in enumerate(masm):
        if m['kind'] != 'instr':
            continue
        parts = [m['text']]
        if re.fullmatch(r'movi? r\d, [A-Za-z_]\w*', m['text']) and not re.fullmatch(r'movi? r\d, (r\d|pc|sp|bp|sr|lr)', m['text']):
            reg, label = re.fullmatch(r'movi? (r\d), (\w+)', m['text']).groups()
            parts = [f'lui {reg}, {label}', f'addis {reg}, {label}']
        m['words'] = []
        for part in parts:
            if program[p]['text'] != part:
                raise Stop(f'myas parsed {program[p]["text"]!r} where the assembly has {part!r}')
            addr = start + 4 * len(words)
            w = word_at(text, base, addr)
            o = int.from_bytes(obj_bytes[4 * len(words):4 * len(words) + 4], 'big')
            mnemonic = part.split(' ')[0]
            fmt = shape(part)
            if ops.get(w >> 26) != mnemonic:
                raise Stop(f'the word at {addr:#x} is {ops.get(w >> 26)}, the assembly says {mnemonic}')
            entry = {'a': addr, 'w': w, 'o': o, 'm': mi, 'asm': part, 'f': fmt, 'fields': decode(w, fmt, ops, regs),
                     'fixup': program[p]['fixup']}
            if fmt == 'L':
                off = entry['fields'][1]['s']
                target = addr + off
                entry['to'] = target
                entry['toName'] = symbols.get(target, '').split('-[')[0]
            if fmt == 'RL':
                label = part.split(', ')[1]
                full = by_name.get(label)
                entry['label'] = label
                entry['full'] = full
            m['words'].append(len(words))
            words.append(entry)
            p += 1
    if start + 4 * len(words) != end:
        raise Stop(f'{FUNCTION} is {end - start} bytes in the linked program, the assembly makes {4 * len(words)}')
    # The object's words are the function's too: the object's text starts with it.
    if len(obj_bytes) < 4 * len(words):
        raise Stop('the object is shorter than the function')

    # Labels the jumps go to, by address, so a word can name where it goes.
    label_at = {}
    k = 0
    for m in masm:
        if m['kind'] == 'label':
            label_at[start + 4 * k] = m['text'][:-1]
        if m['kind'] == 'instr':
            k += len(m['words'])
    for w in words:
        if 'to' in w and not w['toName']:
            w['toName'] = label_at.get(w['to'], '')

    strings = {}
    for label, d in data_labels.items():
        if label.startswith('sv_') and 'word' in d:
            body = data_labels.get(d['word'][0], {}).get('bytes', [])
            strings[label] = {'addr': by_name.get(label), 'len': int(d['word'][1]),
                              'text': bytes(body).split(b'\0')[0].decode('utf-8', 'replace'),
                              'bytesAddr': by_name.get(d['word'][0])}

    callees = {}
    for w in words:
        if w['asm'].startswith('call '):
            f = next((f for f in funcs if f['a'] == w['to']), None)
            if f:
                nxt = next(a for a in ends if a > f['a'])
                callees[f['name']] = {'a': f['a'], 'file': f['file'], 'size': nxt - f['a']}

    # __START__, where main's return value goes.
    start_masm = (build / 'user' / 'obj' / APP / 'system/MyOS/user/lib/start.masm')
    start_lines = [l.strip() for l in start_masm.read_text(encoding='utf-8').split('\n')
                   if l.strip() and not l.strip().startswith(';') and not l.strip().endswith(':')
                   and not l.strip().startswith(('import', 'export'))] if start_masm.exists() else []
    entry_addr = by_name.get('__START__')
    entry_words = [{'a': entry_addr + 4 * i, 'w': word_at(text, base, entry_addr + 4 * i), 'asm': s,
                    'fields': decode(word_at(text, base, entry_addr + 4 * i), shape(s), ops, regs)}
                   for i, s in enumerate(start_lines)] if entry_addr is not None else []

    # Which system call __START__ makes with main's value: the number it puts in r1 before `syscall`.
    entry_call = None
    for a, b in zip(start_lines, start_lines[1:]):
        m = re.fullmatch(r'movi r1, (\d+)', a)
        if m and b == 'syscall':
            names = trace.contract_enum(ROOT / 'contracts/myos/syscall.contract.mln', 'Syscall')
            entry_call = {'number': int(m.group(1)), 'name': names.get(int(m.group(1)))}
    tree_out = [{'id': n['id'], 'd': n['d'], 'text': n['text'], 'kind': n['kind'], 'value': n['value'],
                 'role': n['role'], 'parent': n['parent'], 'own': n.get('own', [])} for n in nodes]
    tok_out = [{'i': i, 'kind': t['kind'], 'v': t['value'], 'line': t['line'], 'col': t['col'], 'len': t['len']}
               for i, t in enumerate(tokens)]
    # The .func line names the source by its absolute path; the page shows it from the repository's root.
    for m in masm:
        m['text'] = m['text'].replace(str(ROOT) + '/', '')
    masm_out = [{k: m[k] for k in ('text', 'kind', 'owner', 'what', 'words') if k in m} for m in masm]

    built = trace.build_info(build, trace.load_programs(build))
    sources = dict(built['sources'])
    for repo in TOOLCHAIN:
        sources[repo] = trace.git_head(ROOT / repo)
    first_line = tokens[first]['line']
    last_line = tokens[last]['line']
    same = same_as_today(files)
    doc = {
        'title': f'{SOURCE} の {name} が機械語になるまで',
        'date': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
        'sources': sources,
        'app': APP, 'source': SOURCE, 'function': FUNCTION, 'name': name,
        'files': {k: trace.relative(str(p)) for k, p in files.items()},
        'mtimes': mtimes, 'stale': stale,
        'lines': source.split('\n'), 'range': [first_line, last_line], 'tokenRange': [first, last],
        'fileTokens': sum(1 for t in tokens if t['kind'] != 'EOT'),
        'tokens': tok_out, 'tree': tree_out, 'masm': masm_out, 'words': words,
        'strings': strings, 'callees': callees,
        'lineTable': [l for l in line_table if start <= l['a'] < end],
        'start': start, 'end': end, 'base': base,
        'entry': entry_words, 'entryCall': entry_call,
        'sameAsToday': same,
        'plainCalls': plain_call_locs(build),
        'isa': {'ops': {f'{k}': v for k, v in sorted(ops.items())}, 'regs': regs},
    }
    out = HERE / 'data' / 'compiler.json'
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'wrote {out.relative_to(ROOT)}: {len(tok_out)} tokens, {len(tree_out)} tree lines, '
          f'{sum(1 for m in masm if m["kind"] == "instr")} assembly lines, {len(words)} words'
          + (f' (older than the source: {", ".join(stale)})' if stale else ''))


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--build', type=Path, default=ROOT / 'build')
    parser.add_argument('--allow-stale', action='store_true', help='record even when a stage is older than the source')
    args = parser.parse_args()
    try:
        record(args)
    except Stop as e:
        sys.exit(f'record.py: {e}')


if __name__ == '__main__':
    main()
