"""Cuts a source file into the pieces the map shows inside it: functions, types, data and the rest.

Every line belongs to exactly one piece, so the lines of a file's pieces add up to the file's. A piece is
[name, kind, first line, number of lines]; a Rust block under #[cfg(test)] is the tests and is not counted. Kind is fn (a function or method), decl (a function declared without
its body, like a C prototype), type (struct, enum, class, impl header and the like), data (a global, a table, a
constant) or rest (imports, comments, blank lines between).
The cutting reads the text the way the languages nest it (braces, indentation, labels), not the way their
compilers parse it, so a name can be off where the code does something unusual; the line counts stay exact.
"""
import re

KIND = {'.mln': 'brace', '.c': 'brace', '.h': 'brace', '.cpp': 'brace', '.hpp': 'brace', '.java': 'brace',
        '.rs': 'brace', '.js': 'brace', '.mjs': 'brace', '.ts': 'brace', '.py': 'py', '.masm': 'asm',
        '.v': 'verilog', '.html': 'html'}

WORD = r'[A-Za-z_][A-Za-z0-9_]*'
CONTAINER = re.compile(r'^\s*(?:export\s+|pub(?:\([^)]*\))?\s+|public\s+|private\s+|protected\s+|abstract\s+|final\s+|static\s+|default\s+|unsafe\s+)*'
                       r'(impl|extend|class|interface|trait|mod|namespace)\b(.*)$')
TYPE = re.compile(r'^\s*(?:export\s+|pub(?:\([^)]*\))?\s+|typedef\s+|public\s+|static\s+|final\s+)*(struct|enum|union|record|type|model|entity)\s+(' + WORD + ')')
CALLISH = re.compile(r'(' + WORD + r')\s*(?:<[^()]*>)?\s*\($')
NOT_NAMES = {'if', 'while', 'for', 'switch', 'return', 'case', 'sizeof', 'catch', 'match', 'loop', 'else', 'do',
             'new', 'typeof', 'await', 'yield', 'throw', 'defined', 'pub'}   # pub(crate) fn …


def strip_code(line, state):
    """The line without strings, character literals and comments; state carries a /* */ or ` across lines."""
    out, i, n = [], 0, len(line)
    while i < n:
        if state.get('block'):
            j = line.find('*/', i)
            if j < 0:
                return ''.join(out)
            state['block'] = False
            i = j + 2
            continue
        if state.get('tick'):
            j = line.find('`', i)
            if j < 0:
                return ''.join(out)
            state['tick'] = False
            out.append('``')
            i = j + 1
            continue
        c = line[i]
        if c == '/' and line.startswith('//', i):
            break
        if c == '/' and line.startswith('/*', i):
            state['block'] = True
            i += 2
            continue
        if c == '`' and state.get('js'):
            state['tick'] = True
            i += 1
            continue
        if c == '"':
            j = i + 1
            while j < n and line[j] != '"':
                j += 2 if line[j] == '\\' else 1
            out.append('""')
            i = j + 1
            continue
        if c == "'":
            m = re.match(r"'(?:\\.[^']*|[^'\\])'", line[i:])
            if m:
                out.append("''")
                i += m.end()
                continue
        out.append(c)
        i += 1
    return ''.join(out)


def signature_name(head):
    """The name a brace block's header gives it, and its kind."""
    flat = re.sub(r'\s+', ' ', head).strip()
    m = CONTAINER.match(flat)
    if m:
        word, rest = m.group(1), m.group(2)
        names = re.findall(WORD, re.sub(r'<[^<>]*>', '', rest))
        names = [x for x in names if x not in ('for', 'extends', 'implements', 'where', 'Self', 'self', 'unsafe', 'pub', 'class')]
        if word == 'impl' and ' for ' in f' {rest} ':
            after = rest.split(' for ', 1)[1]
            names = re.findall(WORD, re.sub(r'<[^<>]*>', '', after)) or names
        return (names[0] if names else word), 'container', word
    m = TYPE.match(flat)
    if m:
        return m.group(2), 'type', m.group(1)
    before = flat.split('{', 1)[0].rstrip()
    if '=>' in before or re.search(r'=\s*(?:async\s+)?(?:function\b|\()', before):
        m = re.search(r'(?:const|let|var)\s+(' + WORD + r')\s*=', before)
        if m:
            return m.group(1), 'fn', None
    if '(' in before:
        depth, cut = 0, None
        for i, c in enumerate(before):
            if c == '(':
                if depth == 0 and cut is None:
                    cut = i
                depth += 1
            elif c == ')':
                depth -= 1
        # the name is the last word before the parameter list that is not a receiver like (Self self)
        head, owner = before, ''
        while True:
            m = re.search(r'(' + WORD + r')\s*(?:<[^()]*>)?\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)', head)
            if not m:
                break
            name = m.group(1)
            if name in NOT_NAMES or name in ('fn', 'function'):
                head = head[m.end():]
                continue
            recv = re.fullmatch(r'\s*(?:borrow\s+|move\s+)?(' + WORD + r')(?:\s*<[^()]*>)?\s*\**\s*' + WORD + r'\s*', m.group(2) or '')
            if recv and re.search(r'\)\s*' + WORD + r'\s*\(', head[m.start():]):
                owner = '' if recv.group(1) == 'Self' else recv.group(1) + '.'
                head = head[m.end():]
                continue
            return owner + name, 'fn', None
        m = re.search(r'\bfn\s+(' + WORD + ')', before)
        if m:
            return m.group(1), 'fn', None
        m = re.search(r'\bfunction\s*\*?\s*(' + WORD + ')', before)
        if m:
            return m.group(1), 'fn', None
    m = re.search(r'(' + WORD + r')\s*(?:=|:)\s*$', before)
    if m:
        return m.group(1), 'data', None
    words = re.findall(WORD, before)
    return (words[-1] if words else '{}'), 'data', None


def statement_kind(text):
    """What a statement that ends with ; at the top says it is."""
    flat = re.sub(r'\s+', ' ', text).strip()
    if re.match(r'^(import|export \{|export \*|namespace|package|use|mod |#|from |using|extern crate|@)', flat) or not flat:
        return None, 'rest'
    if re.match(r'^(?:export\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:typedef|type)\b', flat):
        m = re.findall(WORD, flat.split('=')[0])
        return (m[-1] if m else 'type'), 'type'
    m = re.match(r'^(' + WORD + r')\s+has\s+(?:many|one|an?)\s+(' + WORD + r')\s+as\s+(' + WORD + r')(?:\s*/\s*(' + WORD + r'))?', flat)
    if m:   # a model's relation: X has many Y as a / b
        return f'{m.group(1)}.{m.group(3)}', 'data'
    m = re.match(r'^(?:pub(?:\([^)]*\))?\s+)?(?:const|static)\s+(?:mut\s+)?(' + WORD + r')\s*:', flat)
    if m:   # Rust: const NAME: T = …
        return m.group(1), 'data'
    before = flat.split('=', 1)[0]
    before = re.sub(r'\[[^\]]*\]', '', before)
    if '(' in before and not re.search(r'\bfn\s*\(', before):
        m = CALLISH.search(before.split('(', 1)[0] + '(')
        if m and m.group(1) not in NOT_NAMES:
            return m.group(1), 'decl'    # a declaration without a body, e.g. a C prototype
    words = re.findall(WORD, before)
    return (words[-1] if words else None), 'data'


def brace_pieces(lines, js=False, start=0, end=None, prefix='', depth_names=True):
    """Pieces of a brace language between lines start and end (0-based, end exclusive)."""
    end = len(lines) if end is None else end
    state = {'js': js}
    pieces = []
    i = start
    while i < end:
        code = strip_code(lines[i], state)
        if not code.strip() or code.lstrip().startswith('#') and not js:
            if re.match(r'^\s*#\[cfg\(test\)\]', code):
                state['test'] = True
            pieces.append([None, 'rest', i, 1])
            i += 1
            continue
        test, state['test'] = state.get('test', False), False
        if re.match(r'^\s*(?:import\b|export\s*[{*]|use\s|namespace\b|package\b|from\s|module\s|require\b|#)', code) and not re.search(r'\b(fn|function|class|impl)\b', code):
            j = i
            while j + 1 < end and not re.search(r';\s*$', code) and not re.search(r'\bfrom\s*["\'`][^"\'`]*["\'`]', lines[j]):
                j += 1
                code = strip_code(lines[j], state)
            pieces.append([None, 'rest', i, j - i + 1])
            i = j + 1
            continue
        # a top-level statement starts here: read until it ends at depth 0
        first, depth, opened, head = i, 0, False, []
        j = i
        body_start = None
        while j < end:
            c = code if j == i else strip_code(lines[j], state)
            for ch in c:
                if ch == '{':
                    if depth == 0 and body_start is None:
                        body_start = j
                    depth += 1
                    opened = True
                elif ch == '}':
                    depth = max(0, depth - 1)
            if body_start is None:
                head.append(c)
            else:
                head.append(c.split('{', 1)[0] if j == body_start else '')
            if opened and depth == 0:
                break
            if not opened and re.search(r';\s*$', c):
                break
            if not opened and j + 1 < end and not c.strip():
                break
            j += 1
        j = min(j, end - 1)
        text = ' '.join(head)
        if test:   # #[cfg(test)] mod tests { … }
            pieces.append([None, 'test', first, j - first + 1])
            i = j + 1
            continue
        if opened:
            name, kind, word = signature_name(text + '{')
            tail = re.search(r'\}\s*(' + WORD + r')\s*(?:\[[^\]]*\])?\s*[;,=]', strip_code(lines[j], {}) if j < len(lines) else '')
            if tail and re.match(r'^\s*(?:typedef\s+)?(?:struct|enum|union)\b', text) and name in ('struct', 'enum', 'union', 'typedef', '{}'):
                name, kind = tail.group(1), 'type'   # typedef struct { … } Name;
            if kind == 'container' and depth_names:
                # members inside: methods as Container.method
                inner = brace_pieces(lines, js, body_start + 1, j, prefix=f'{prefix}{name}.', depth_names=False) if j > body_start else []
                pieces.append([None, 'rest', first, body_start - first + 1])
                pieces.extend(inner)
                if j > body_start:
                    pieces.append([None, 'rest', j, 1])
            else:
                pieces.append([prefix + name, 'fn' if kind == 'fn' else ('type' if kind in ('type', 'container') else 'data'), first, j - first + 1])
        else:
            name, kind = statement_kind(text)
            pieces.append([prefix + name if name else None, kind if name else 'rest', first, j - first + 1])
        i = j + 1
    return pieces


def py_pieces(lines):
    pieces, i, n = [], 0, len(lines)
    def block_end(k, indent):
        j = k + 1
        while j < n:
            s = lines[j]
            if s.strip() and not s.lstrip().startswith('#') and len(s) - len(s.lstrip()) <= indent:
                break
            j += 1
        while j - 1 > k and not lines[j - 1].strip():
            j -= 1
        return j
    while i < n:
        s = lines[i]
        m = re.match(r'^(\s*)(?:async\s+)?(def|class)\s+(' + WORD + ')', s)
        if m and not m.group(1):
            j = block_end(i, 0)
            while i > 0 and pieces and pieces[-1][1] == 'rest' and lines[pieces[-1][2]].lstrip().startswith('@'):
                pieces.pop(); i -= 1
            if m.group(2) == 'class':
                cls = m.group(3)
                pieces.append([cls, 'type', i, 1])
                k = i + 1
                while k < j:
                    mm = re.match(r'^(\s+)(?:async\s+)?def\s+(' + WORD + ')', lines[k])
                    if mm:
                        e = block_end(k, len(mm.group(1)))
                        pieces.append([f'{cls}.{mm.group(2)}', 'fn', k, e - k])
                        k = e
                    else:
                        if pieces[-1][0] == cls and pieces[-1][2] + pieces[-1][3] == k:
                            pieces[-1][3] += 1
                        else:
                            pieces.append([None, 'rest', k, 1])
                        k += 1
            else:
                pieces.append([m.group(3), 'fn', i, j - i])
            i = j
            continue
        m = re.match(r'^(' + WORD + r')\s*(?::[^=]*)?=', s)
        if m and not s.startswith(' '):
            j = i + 1
            depth = s.count('(') + s.count('[') + s.count('{') - s.count(')') - s.count(']') - s.count('}')
            while j < n and depth > 0:
                depth += lines[j].count('(') + lines[j].count('[') + lines[j].count('{') - lines[j].count(')') - lines[j].count(']') - lines[j].count('}')
                j += 1
            pieces.append([m.group(1), 'data', i, j - i])
            i = j
            continue
        pieces.append([None, 'rest', i, 1])
        i += 1
    return pieces


def asm_pieces(lines):
    pieces, cur = [], None
    for i, s in enumerate(lines):
        m = re.match(r'^(' + WORD + r'):', s)
        if m:
            cur = [m.group(1), 'fn', i, 1]
            pieces.append(cur)
        elif cur is not None and not re.match(r'^\s*import\b', s):
            cur[3] += 1   # up to the next label, comments and blank lines included, so a link reaches its last line
        else:
            pieces.append([None, 'rest', i, 1])
    return pieces


def verilog_pieces(lines):
    pieces, cur = [], None
    mark = re.compile(r'^\s*(module|function|task|always|initial|endmodule|assign|localparam|parameter)\b(.*)')
    for i, s in enumerate(lines):
        m = mark.match(s)
        if m and m.group(1) != 'endmodule':
            label = (m.group(1) + ' ' + re.sub(r'\s+', ' ', m.group(2)).strip())[:48].rstrip(' (;')
            if m.group(1) in ('assign', 'localparam', 'parameter') and cur and cur[0].split(' ')[0] == m.group(1):
                cur[3] += 1
                continue
            cur = [label, 'fn' if m.group(1) in ('function', 'task', 'always', 'initial') else ('type' if m.group(1) == 'module' else 'data'), i, 1]
            pieces.append(cur)
        elif cur is not None:
            cur[3] += 1
        else:
            pieces.append([None, 'rest', i, 1])
    return pieces


def html_pieces(lines):
    """The <style> blocks as one piece each, the <script> blocks cut like JavaScript, the markup as rest."""
    pieces, i, n = [], 0, len(lines)
    while i < n:
        s = lines[i]
        if re.search(r'<style\b', s):
            j = i
            while j < n and '</style>' not in lines[j]:
                j += 1
            pieces.append(['<style>', 'data', i, min(j, n - 1) - i + 1])
            i = j + 1
            continue
        if re.search(r'<script\b(?![^>]*\bsrc=)', s) and '</script>' not in s:
            j = i + 1
            while j < n and '</script>' not in lines[j]:
                j += 1
            pieces.append([None, 'rest', i, 1])
            pieces.extend(brace_pieces(lines, js=True, start=i + 1, end=min(j, n)))
            if j < n:
                pieces.append([None, 'rest', j, 1])
            i = j + 1
            continue
        pieces.append([None, 'rest', i, 1])
        i += 1
    return pieces


def pieces_of(suffix, text):
    """[name, kind, first line (1-based), lines] for each named piece, plus one ['', 'rest', 0, n] for the rest."""
    lines = text.split('\n')
    if lines and lines[-1] == '':
        lines.pop()
    kind = KIND.get(suffix)
    if kind == 'brace':
        raw = brace_pieces(lines, js=suffix in ('.js', '.mjs', '.ts'))
    elif kind == 'py':
        raw = py_pieces(lines)
    elif kind == 'asm':
        raw = asm_pieces(lines)
    elif kind == 'verilog':
        raw = verilog_pieces(lines)
    elif kind == 'html':
        raw = html_pieces(lines)
    else:
        raw = [[None, 'rest', 0, len(lines)]]
    named, rest, test = [], 0, 0
    for name, k, first, count in raw:
        if k == 'test':
            test += count
        elif k == 'rest' or not name:
            rest += count
        else:
            named.append([name, k, first + 1, count])
    assert sum(p[3] for p in named) + rest + test == len(lines), (suffix, sum(p[3] for p in named), rest, test, len(lines))
    return named, rest, len(lines) - test
