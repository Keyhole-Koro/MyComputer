"""Records what the chapter 「コンパイラ」 shows: one line of count.mln through every stage of mlc and myas.

The line is line 11 of system/MyOS/user/apps/count.mln, `while (i <= 10) {`. The recorder copies the program and the
library it imports from the commits the root pins (git show) into build/course-sandbox/learn-compiler/rec/ and builds
the copy there the way the system builds a user program (qa/runners/build_toolchain.py: mlc --line-info, myas, then
mllinker at the user base with the executable header), asking myas for its report. Nothing in the shared build/ and
nothing in the source tree is written.

From that build it reads mlc's tokens (count_tokens.txt), its tree (count_ast.txt) and its assembly (count.masm);
myas's object (count.mobj: the words, the labels, the holes the linker fills, the line rows); and the linked program's
line table and symbol map (count.mbin.lines, .map). Words are decoded with the opcodes of
toolchain/MyAssembler/src/instructions.c at the pinned commit, and each part is checked against the others: a token
that is not where the source goes on, a tree or an assembly that is not shaped the way the chapter says, or a word
whose opcode is not the assembly's, stops the recorder.

The comparison compiles the same loop written in C (count.c below) with the gcc and clang on this machine.

    python3 docs/atlas/pages/learn-compiler/record.py
"""
from __future__ import annotations

import datetime
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

# Nothing is written beside the code this reads: not even Python's bytecode for the linker's tools it imports.
sys.dont_write_bytecode = True

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / 'data'
SANDBOX = ROOT / 'build' / 'course-sandbox' / 'learn-compiler' / 'rec'
sys.path.insert(0, str(HERE.parent / '_course'))
from excerpts import cut, pins, show, sources  # noqa: E402

LINE = 11                                   # the line the chapter follows
APP_FILES = ['user/apps/count.mln', 'user/lib/start.masm', 'user/lib/sys.masm', 'user/lib/ulib.unsafe.mln']
MLC = 'toolchain/MyLangCompiler'
MYAS = 'toolchain/MyAssembler'
LINKER = 'toolchain/MyLinker'

# id: (repository, file, [pieces], language); the pieces are _course/excerpts.py's.
EXCERPTS = {
    # the program, and the driver
    'app.count': ('system/MyOS', 'user/apps/count.mln', [('fn', 'export i32 main() {')], 'mln'),
    'mlc.compile': (MLC, 'src/driver/driver_compile.c', [('fn', 'int compile_one(const DriverOptions *opts')], 'c'),
    # the lexer
    'mlc.lexer': (MLC, 'src/frontend/lexer/lexer.c', [('fn', 'Token *lexer(char *input)')], 'c'),
    'mlc.next': (MLC, 'src/frontend/lexer/lexer.c', [
        ('lines', 'if (isspace(*ctx->ptr)) {', 'continue;', 1),
        ('lines', 'if (isOperator(ctx->ptr, &kind, buffer)) {', 'if (kind == LT && (ctx->last_token_kind == RETURN'),
        ('lines', 'int tok_line = ctx->line, tok_col = ctx->col;', 'return t;', 1),
        ('lines', 'if (isReservedWord(ctx->ptr, &kind, buffer)) {', 'if (isReservedWord(ctx->ptr, &kind, buffer)) {'),
        ('lines', 'if (isNumber(ctx->ptr, buffer, &consumed_len)) {', 'if (isNumber(ctx->ptr, buffer, &consumed_len)) {'),
        ('lines', 'if (isIdentifier(ctx->ptr, buffer)) {', 'if (isIdentifier(ctx->ptr, buffer)) {')], 'c'),
    'mlc.ops': (MLC, 'src/frontend/lexer/lexer.c', [('lines', 'StringTokenKindMap operators[] = {', '};')], 'c'),
    'mlc.isop': (MLC, 'src/frontend/lexer/lexer.c', [('fn', 'bool isOperator(char *ptr, TokenKind *tk, char *buffer)')], 'c'),
    'mlc.reserved': (MLC, 'src/frontend/lexer/lexer.c', [('fn', 'bool isReservedWord(char *ptr, TokenKind *tk, char *buffer)')], 'c'),
    # the parser
    'mlc.stmt': (MLC, 'src/frontend/parser/parser_stmt.c', [('lines', 'ASTNode *parse_stmt(ParserContext *context, Token **cur) {', 'if ((*cur)->kind == RETURN) return parse_return_stmt(context, cur);'),
                                                            ('fn', 'ASTNode *parse_while_stmt(ParserContext *context, Token **cur)')], 'c'),
    'mlc.binop': (MLC, 'src/frontend/parser/parser_expr_binop.c', [('fn', 'ASTNode *parse_add(ParserContext *context, Token **cur)'),
                                                                  ('fn', 'ASTNode *parse_relational(ParserContext *context, Token **cur)'),
                                                                  ('fn', 'ASTNode *parse_equality(ParserContext *context, Token **cur)')], 'c'),
    'mlc.top': (MLC, 'src/frontend/parser/parser_expr_binop.c', [('fn', 'ASTNode *parse_assign_expr(ParserContext *context, Token **cur)'),
                                                                ('fn', 'ASTNode *parse_expr(ParserContext *context, Token **cur)')], 'c'),
    'mlc.primary': (MLC, 'src/frontend/parser/parser_expr_primary.c', [('lines', 'ASTNode *parse_primary(ParserContext *context, Token **cur) {', 'return node;', 1),
                                                                      ('lines', 'if (token_is_name(*cur)) {', 'return parse_identifier_primary(context, cur);', 1),
                                                                      ('lines', 'ASTNode *node = new_identifier(name);', 'set_node_loc_from_tokens(node, tok, NULL);')], 'c'),
    'mlc.block': (MLC, 'src/frontend/parser/parser_stmt.c', [('fn', 'ASTNode *parse_block(ParserContext *context, Token **cur) {')], 'c'),
    'mlc.loc': (MLC, 'inc/mylang/frontend/parser_internal.h', [('fn', 'static inline void set_node_range_from_children(ASTNode *node, ASTNode *start, ASTNode *end)')], 'h'),
    # the passes and the checks
    'mlc.pipeline': (MLC, 'src/frontend/pipeline/frontend_pipeline.c', [('fn', 'static void lower_program(ParserContext *context, ASTNode *program)'),
                                                                       ('fn', 'ASTNode *parse_program(Token **cur)')], 'c'),
    'mlc.rewrite': (MLC, 'src/frontend/parser/parser_rewrite.c', [('fn', 'static const char *exported_name(ParserContext *context'),
                                                                 ('lines', 'case AST_BLOCK: {', 'rewrite_scope_free(local_scope);', 2)], 'c'),
    'mlc.find': (MLC, 'src/semantic/semantic_bindings.c', [('fn', 'SemanticBinding *semantic_find_binding(SemanticContext *ctx, const char *name)')], 'c'),
    'mlc.use': (MLC, 'src/semantic/semantic_walk_expr.c', [('lines', 'binding = semantic_find_binding(ctx, ident->identifier.name);', '"undefined identifier', 2)], 'c'),
    'mlc.walk': (MLC, 'src/semantic/semantic_walk_stmt.c', [('lines', 'case AST_WHILE: {', 'break;', 1)], 'c'),
    'mlc.decl': (MLC, 'src/semantic/semantic_walk_stmt.c', [('lines', 'is_copy = semantic_type_is_copy(ctx, node->var_decl.var_type);', 'semantic_declare_binding(ctx, node->var_decl.name')], 'c'),
    'mlc.bintype': (MLC, 'src/semantic/semantic_check.c', [('lines', 'void semantic_check_binary_type(SemanticContext *ctx, ASTNode *node) {', 'if (!semantic_infer_expr_type(ctx, node->binary.right, &right)) return;'),
                                                          ('lines', 'if (semantic_binary_is_comparison(node->binary.op) || semantic_binary_is_logical(node->binary.op)) {', '} else if (semantic_binary_is_arithmetic(node->binary.op)) {'),
                                                          ('lines', 'semantic_error_code_at(ctx, semantic_location_from_ast(node),', 'SEMCODE_INVALID_BINARY_OPERANDS,')], 'c'),
    'mlc.infer': (MLC, 'src/semantic/semantic_infer.c', [('lines', 'binding = semantic_find_binding(ctx, expr->identifier.name);', 'return 1;', 1),
                                                        ('lines', 'if (semantic_binary_is_comparison(expr->binary.op) || semantic_binary_is_logical(expr->binary.op)) {', 'return 1;', 1),
                                                        ('lines', 'case AST_NUMBER:', 'return 1;')], 'c'),
    'mlc.condtype': (MLC, 'src/semantic/semantic_check.c', [('fn', 'void semantic_check_condition_type(SemanticContext *ctx, ASTNode *cond)')], 'c'),
    'mlc.loop': (MLC, 'src/semantic/semantic_walk_stmt.c', [('fn', 'static void loop_leave(SemanticContext *ctx, SemanticLoopFrame *frame, int falls_through)')], 'c'),
    # the code generator
    'mlc.func': (MLC, 'src/backend/codegen/codegen_func.c', [('lines', 'int local_count = collect_locals(cc, fn->fundef.body, NULL);', 'collect_locals(cc, fn->fundef.body, locals);', 1),
                                                            ('lines', 'int frame_slots = local_count + param_count + cc->drop_binding_count +', '(ret_agg_size > 0 ? 1 : 0) + (needs_drop_return_slot ? 1 : 0);'),
                                                            ('lines', 'sb_append(sb, "; prologue\\n");', 'sb_append(sb, "  mov bp, sp\\n  addis sp, -%d\\n", frame_slots * SLOT_SIZE);')], 'c'),
    'mlc.walklocals': (MLC, 'src/backend/codegen/codegen_locals.c', [('lines', 'case AST_VAR_DECL:', 'break;'), ('lines', 'case AST_WHILE:', 'break;')], 'c'),
    'mlc.slots': (MLC, 'src/backend/codegen/codegen_slots.c', [('lines', 'int param_offset(int n)', 'int local_offset(int param_count, int n)')], 'c'),
    'mlc.loadvar': (MLC, 'src/backend/codegen/codegen_lvalue.c', [('lines', 'int local_idx = local_index_last(name, locals, local_count);', 'emit_load_width_from_addr(sb, target_reg, "r3", scalar_var_width_bytes(cc, name));', 0)], 'c'),
    'mlc.genstmt': (MLC, 'src/backend/codegen/codegen_stmt.c', [('nth', 2, ('lines', 'static void gen_stmt_labeled(CompilerContext *cc, ASTNode *node, StringBuilder *sb,', 'switch (node->type)')),
                                                               ('lines', 'case AST_WHILE:', 'break;')], 'c'),
    'mlc.debugloc': (MLC, 'src/backend/codegen/codegen_debug.c', [('fn', 'void codegen_debug_loc(StringBuilder *sb, int line)')], 'c'),
    'mlc.while': (MLC, 'src/backend/codegen/codegen_loops.c', [('lines', 'int cur = next_label(cc);', 'sb_append(sb, "%s:\\n", end_label);')], 'c'),
    'mlc.loopcond': (MLC, 'src/backend/codegen/codegen_loops.c', [('fn', 'static void emit_loop_condition(CompilerContext *cc, ASTNode *cond, StringBuilder *sb,')], 'c'),
    'mlc.cond': (MLC, 'src/backend/codegen/codegen_cond.c', [('lines', '// Generate left and right expressions into r2 and r3. The right operand may', 'sb_append(sb, "  cmp r2, r3\\n");'),
                                                            ('lines', 'case LT: // <', 'break;'),
                                                            ('lines', 'case GT: // >', 'break;'),
                                                            ('lines', 'case LTE: // <= → !(a > b)', 'break;')], 'c'),
    'mlc.const': (MLC, 'src/backend/codegen/codegen_strings.c', [('lines', 'void emit_load_const(CompilerContext *cc, StringBuilder *sb, const char *target_reg, long value)', 'return;', 1)], 'c'),
    'mlc.args': (MLC, 'src/backend/codegen/codegen_call.c', [('fn', 'void emit_reg_args(CompilerContext *cc, ASTNode *node, const FunctionSig *sig, int fixed_count,')], 'c'),
    'mlc.argregs': (MLC, 'src/backend/codegen/codegen_context.c', [('lines', 'const char *arg_regs[REG_ARG_COUNT] = {"r5", "r6", "r7"};', 'const char *arg_regs[REG_ARG_COUNT] = {"r5", "r6", "r7"};')], 'c'),
    'mlc.pkgcall': (MLC, 'src/frontend/parser/parser_expr_postfix.c', [('lines', 'if (node->type == AST_IDENTIFIER && is_imported_package(context, node->identifier.name)) {', 'node = new_identifier(buf);'),
                                                                      ('lines', '} else if ((*cur)->kind == L_PARENTHESES &&', 'int line = node->line;', 0),
                                                                      ('nth', 2, ('lines', 'node->line = line;', 'node->line = line;'))], 'c'),
    # the assembler
    'as.jumps': (MYAS, 'src/instructions.c', [('lines', '// control flow', '{"call",  0x1B},')], 'c'),
    'as.passes': (MYAS, 'src/codeGen.c', [('lines', 'lay_out_blocks(&cg, head);', 'add_imports(&cg);'), ('lines', 'emit_blocks(&cg, head, out);', 'emit_blocks(&cg, head, out);')], 'c'),
    'as.layout': (MYAS, 'src/codeGen.c', [('fn', 'static void lay_out_blocks(CodeGen *cg, AsmBlock *head)')], 'c'),
    'as.rr': (MYAS, 'src/codeGen.c', [('fn', 'uint32_t encodeRegReg(InstrRegReg instr)'), ('lines', 'uint32_t encodeRegImm21(InstrRegImm21 instr) {', 'uint32_t encodeRegImm21(InstrRegImm21 instr) {'),
                                      ('lines', 'return ENCODE(instr.opcode, 26) | ENCODE(instr.reg1, 21) | ENCODE(instr.imm21 & 0x1FFFFF, 0);', 'return ENCODE(instr.opcode, 26) | ENCODE(instr.reg1, 21) | ENCODE(instr.imm21 & 0x1FFFFF, 0);', 1)], 'c'),
    'as.label': (MYAS, 'src/codeGen.c', [('lines', 'uint32_t encodeLabel(LabelMap *labelMap, InstrLabel instr, uint32_t currentPC) {', 'int32_t offset = substraction_26bit(targetAddr, currentPC);'),
                                         ('lines', 'uint32_t offsetMasked = ((uint32_t)offset) & 0x03FFFFFF;', 'return instruction;')], 'c'),
    'as.encode_at': (MYAS, 'src/codeGen.c', [('fn', 'static uint32_t encode_at(CodeGen *cg, AsmInstr *inst, uint32_t pc)')], 'c'),
    'as.movi': (MYAS, 'src/parser.c', [('lines', '// reg, label: load the label\'s address. An address takes 32 bits', 'return upper;')], 'c'),
    'as.debug': (MYAS, 'src/codeGen.c', [('lines', '} else if (mark->kind == ASM_MARK_LOC) {', '*line = mark->line;'),
                                         ('lines', 'debug->rows[debug->row_count].offset = offset;', 'debug->rows[debug->row_count].line = *line;')], 'c'),
    # the CPU that runs the words
    'emu.jg': ('runtime/MyEmulator', 'src/machine/cpu_exec.rs', [('lines', 'Opcode::Jg => {', 'add_signed(self.cpu.program_counter, offset.wrapping_sub(4));', 1)], 'rust'),
}

# The same program written in C, for the comparison with gcc and clang. The library calls are left undefined: only
# the code of main is read.
COUNT_C = '''void print(const char *s);
void print_i32(int v);
void println(const char *s);
void yield_cpu(void);

int main(void) {
    int i = 1;
    while (i <= 10) {
        print("count ");
        print_i32(i);
        println("");
        int spin = 0;
        while (spin < 20) {
            yield_cpu();
            spin = spin + 1;
        }
        i = i + 1;
    }
    println("done");
    return 0;
}
'''


class Stop(Exception):
    """The stages do not fit together the way the chapter reads them."""


def run(cmd, cwd=ROOT):
    p = subprocess.run([str(c) for c in cmd], cwd=cwd, capture_output=True, text=True)
    if p.returncode != 0:
        raise Stop(f'{" ".join(str(c) for c in cmd)} failed:\n{p.stdout}\n{p.stderr}')
    return p.stdout


# ---- the instruction set, at the pinned commit ----

def isa(repos):
    text = show(repos, MYAS, 'src/instructions.c')
    ops = {int(code, 16): name for name, code in re.findall(r'\{"(\w+)",\s*(0x[0-9A-Fa-f]+)\}', text)}
    regs = re.findall(r'"(\w+)"', re.search(r'register_names\[\]\s*=\s*\{(.*?)\};', text, re.S).group(1))
    jumps = [name for name, _ in re.findall(r'\{"(j\w+)",\s*(0x[0-9A-Fa-f]+)\}', text)]
    return ops, regs, jumps


def shape(asm):
    """The operand form myas reads from one assembly line (parser.c instrRegAppears)."""
    mnemonic, _, rest = asm.partition(' ')
    args = [a.strip() for a in rest.split(',')] if rest.strip() else []
    reg = re.compile(r'^(r[0-7]|pc|sp|bp|sr|lr)$')
    if not args:
        return 'N'
    if len(args) == 1:
        return 'R' if reg.match(args[0]) else 'L'
    if reg.match(args[1]):
        return 'RR'
    if re.match(r'^-?(0x[0-9a-fA-F]+|\d+)$', args[1]):
        return 'RI'
    return 'RL'


def fields(word, fmt, ops, regs):
    """[kind, hi, lo, value, name] for each field of the word in its form, as codeGen.c encodes them."""
    rn = lambda r: regs[r] if r < len(regs) else f'r{r}?'
    op, r1, r2 = word >> 26, (word >> 21) & 31, (word >> 16) & 31
    out = [['op', 31, 26, op, ops.get(op, '?')]]
    if fmt == 'RR':
        out += [['ra', 25, 21, r1, rn(r1)], ['rb', 20, 16, r2, rn(r2)], ['pad', 15, 0, word & 0xFFFF, '']]
    elif fmt in ('RI', 'RL'):
        imm = word & 0x1FFFFF
        out += [['ra', 25, 21, r1, rn(r1)], ['imm', 20, 0, imm, str(imm - (1 << 21) if imm & (1 << 20) else imm)]]
    elif fmt == 'R':
        out += [['ra', 25, 21, r1, rn(r1)], ['pad', 20, 0, word & 0x1FFFFF, '']]
    elif fmt == 'L':
        off = word & 0x3FFFFFF
        out += [['off', 25, 0, off, str(off - (1 << 26) if off & (1 << 25) else off)]]
    else:
        out += [['pad', 25, 0, word & 0x3FFFFFF, '']]
    return out


# ---- the copy and its build ----

def check_toolchain(repos):
    """Is each tool's working tree the commit the root pins, with nothing changed in its sources?"""
    out = {}
    for repo in (MLC, MYAS, LINKER):
        head = subprocess.run(['git', '-C', str(ROOT / repo), 'rev-parse', 'HEAD'], capture_output=True, text=True).stdout.strip()
        dirty = subprocess.run(['git', '-C', str(ROOT / repo), 'status', '--porcelain', '--', 'src', 'inc'], capture_output=True, text=True).stdout.strip()
        out[repo] = head == repos[repo][0] and not dirty
    return out


def build(repos):
    if SANDBOX.exists():
        shutil.rmtree(SANDBOX)
    for rel in APP_FILES:
        dest = SANDBOX / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(show(repos, 'system/MyOS', rel), encoding='utf-8')
    obj, link = SANDBOX / 'obj', SANDBOX / 'link'
    run([sys.executable, ROOT / 'qa/runners/build_toolchain.py', SANDBOX / 'user/lib/start.masm', SANDBOX / 'user/apps/count.mln',
         '-o', link / 'count.mbin', '--build-dir', obj, '--base', '0x40000000', '--header', '--asm-report', '--no-mlc-server', '-j', '1'])
    unit = obj / SANDBOX.relative_to(ROOT) / 'user' / 'apps'
    files = {'source': SANDBOX / 'user/apps/count.mln', 'tokens': unit / 'count_tokens.txt', 'tree': unit / 'count_ast.txt',
             'masm': unit / 'count.masm', 'report': unit / 'count_asm.txt', 'object': unit / 'count.mobj',
             'linked': link / 'count.mbin', 'map': link / 'count.mbin.map', 'lines': link / 'count.mbin.lines'}
    for k, p in files.items():
        if not p.exists():
            raise Stop(f'the build left no {k} ({p})')
    return files


# ---- tokens ----

def read_tokens(path):
    out = []
    for line in path.read_text(encoding='utf-8').split('\n'):
        m = re.match(r'^Token: kind=(\w+), value=(.*)$', line)
        if m:
            out.append({'kind': m.group(1), 'v': m.group(2)})
    return out


def place_tokens(tokens, source):
    """Finds each token in the source in order, past white space and comments: its line and column (from 1, as the
    lexer counts) and its length in the source."""
    at, line, col = 0, 1, 1

    def step(n):
        nonlocal at, line, col
        for c in source[at:at + n]:
            if c == '\n':
                line, col = line + 1, 1
            else:
                col += 1
        at += n

    for t in tokens:
        while at < len(source):
            if source[at].isspace():
                step(1)
            elif source.startswith('//', at):
                end = source.find('\n', at)
                step((len(source) if end < 0 else end) - at)
            elif source.startswith('/*', at):
                step(source.index('*/', at) + 2 - at)
            else:
                break
        if t['kind'] == 'EOT':
            t.update(line=None, col=None, len=0)
            continue
        if t['kind'] == 'STRING_LITERAL':
            end = at + 1
            while source[end] != '"':
                end += 2 if source[end] == '\\' else 1
            length = end + 1 - at
        else:
            if not source.startswith(t['v'], at):
                raise Stop(f'token {t["kind"]} {t["v"]!r} is not where the source goes on: {source[at:at + 20]!r}')
            length = len(t['v'])
        t.update(line=line, col=col, len=length)
        step(length)
    return tokens


# ---- the tree ----

def read_tree(path):
    """The dump as (depth, kind, value) by its two-space indentation."""
    out = []
    for raw in path.read_text(encoding='utf-8').split('\n'):
        if not raw.strip():
            continue
        depth = (len(raw) - len(raw.lstrip(' '))) // 2
        head, _, value = raw.strip().partition(':')
        out.append({'d': depth, 'kind': head.strip(), 'v': value.strip(), 'text': raw.strip()})
    return out


def subtree(nodes, at):
    d0 = nodes[at]['d']
    end = at + 1
    while end < len(nodes) and nodes[end]['d'] > d0:
        end += 1
    return nodes[at:end]


# ---- the assembly ----

def read_masm(path, function):
    lines = path.read_text(encoding='utf-8').split('\n')
    start = lines.index(f'{function}:')
    out = []
    for raw in lines[start:]:
        text = raw.strip()
        if text in ('.data', '.text'):
            break
        if not text:
            continue
        if text.startswith(';'):
            kind = 'comment'
        elif text.startswith('.'):
            kind = 'dir'
        elif text.endswith(':'):
            kind = 'label'
        else:
            kind = 'instr'
            text = re.sub(r'\s+', ' ', text).replace(' ,', ',')
        out.append({'t': text, 'k': kind})
    return out


def read_program(path):
    """myas's report: one parsed line per word it encodes, after 'Program:'."""
    text = path.read_text(encoding='utf-8')
    part = text[text.index('\nProgram:\n') + len('\nProgram:\n'):]
    out = []
    for line in part.split('\n'):
        m = re.match(r'^\s+- (.*?)(\s+\[fixup\])?$', line)
        if m:
            out.append(re.sub(r'\s+', ' ', m.group(1)).replace(' ,', ','))
        elif out and re.match(r'^\S.*:$', line) is None and line.strip() == '':
            continue
    return out


# ---- the object and the linked program ----

def read_object(path):
    sys.path.insert(0, str(ROOT / LINKER / 'tools'))
    from obj_dump import parse_obj  # noqa: E402
    return parse_obj(path)


def read_lines(path):
    files, rows = {}, []
    for line in path.read_text(encoding='utf-8').split('\n'):
        parts = line.split(' ')
        if parts[0] == 'file':
            files[parts[1]] = ' '.join(parts[2:])
        elif parts[0] == 'line':
            rows.append({'a': int(parts[1], 16), 'file': files[parts[2]], 'line': int(parts[3]), 'cost': parts[4]})
    return rows


def read_map(path):
    out = {}
    for line in path.read_text(encoding='utf-8').split('\n'):
        if line.startswith('0x'):
            addr, _, name = line.partition(' ')
            out[name.split('-[')[0]] = out.get(name.split('-[')[0], int(addr, 16))
    return out


def linked_text(path):
    data = path.read_bytes()
    if data[:4] != b'MBIN':
        raise Stop(f'{path.name} has no MBIN header')
    entry, offset, size = (int.from_bytes(data[at:at + 4], 'big') for at in (8, 12, 16))
    return entry & ~0xFFF, data[offset:offset + size]


# ---- the code the chapter reads, checked against itself ----

CHAIN = ['parse_expr', 'parse_assign_expr', 'parse_conditional', 'parse_logical_or', 'parse_logical_and', 'parse_bitwise_or',
         'parse_bitwise_xor', 'parse_bitwise_and', 'parse_equality', 'parse_relational', 'parse_shift', 'parse_add', 'parse_mul',
         'parse_unary', 'parse_postfix', 'parse_primary']


def parse_chain(repos):
    """The functions parse_expr goes down through to read one name, each one calling the next (read from the code)."""
    text = ''.join(show(repos, MLC, f'src/frontend/parser/{f}') for f in
                   ('parser_expr_binop.c', 'parser_expr_unary.c', 'parser_expr_postfix.c', 'parser_expr_primary.c'))
    for a, b in zip(CHAIN, CHAIN[1:]):
        m = re.search(r'\bASTNode \*' + a + r'\(ParserContext \*context, Token \*\*cur\) \{(.*?)\n\}', text, re.S)
        if not m or f'{b}(context, cur)' not in m.group(1):
            raise Stop(f'{a} no longer calls {b}')
    rel = re.search(r'ASTNode \*parse_relational\(.*?\{(.*?)\n\}', text, re.S).group(1)
    right = re.search(r'kind == LTE\) \{.*?new_binary\(LTE, node, (\w+)\(context, cur\)\)', rel, re.S).group(1)
    return CHAIN, CHAIN[CHAIN.index(right):]


def lexer_tables(repos):
    text = show(repos, MLC, 'src/frontend/lexer/lexer.c')
    ops = re.findall(r'\{"((?:[^"\\]|\\.)+)",\s*(\w+)\}', re.search(r'operators\[\] = \{(.*?)\};', text, re.S).group(1))
    words = re.findall(r'\{"(\w+)",\s*(\w+)\}', re.search(r'reservedWords\[\] = \{(.*?)\};', text, re.S).group(1))
    return ops, words


def passes(repos):
    text = show(repos, MLC, 'src/frontend/pipeline/frontend_pipeline.c')
    body = re.search(r'static void lower_program\(.*?\{(.*?)\n\}', text, re.S).group(1)
    return [f for f in re.findall(r'^\s*(\w+)\(context, program', body, re.M) if not f.startswith(('ensure_', 'dom_lowering_', 'append_'))]


def codes(repos):
    text = show(repos, MLC, 'inc/mylang/semantic/diagnostic_codes.h')
    return {k: v for k, v in re.findall(r'#define SEMCODE_(\w+) "(\w+)"', text)}


# ---- gcc and clang on the same loop ----

def c_compilers():
    work = SANDBOX / 'c'
    work.mkdir(parents=True, exist_ok=True)
    (work / 'count.c').write_text(COUNT_C, encoding='utf-8')
    out = {}
    for cc, opt in (('gcc', '-O0'), ('gcc', '-O2'), ('clang', '-O0'), ('clang', '-O2')):
        if not shutil.which(cc):
            continue
        asm = run([cc, opt, '-S', '-o', '-', work / 'count.c'], cwd=work)
        body = asm[asm.index('\nmain:') + 1:]
        lines = []
        for raw in body.split('\n')[1:]:
            t = raw.strip()
            if t.startswith('.cfi_endproc') or t.startswith('.Lfunc_end') or t.startswith('.size'):
                break
            t = t.split('#')[0].strip()
            if not t or t.startswith('.') and not t.endswith(':'):
                continue
            lines.append(re.sub(r'\s+', ' ', t))
        ins = [l for l in lines if not l.endswith(':')]
        ver = run([cc, '--version']).split('\n')[0]
        out[f'{cc} {opt}'] = {'lines': lines, 'count': len(ins), 'version': ver}
    return out


def c_ir():
    """The loop's condition in the forms GCC and Clang keep between the tree and the instructions: GCC's GIMPLE (the
    first lowered form, -fdump-tree-gimple) and Clang's LLVM IR at -O0 and -O2."""
    work = SANDBOX / 'c'
    out = {}
    if shutil.which('gcc'):
        gimple = run(['gcc', '-O0', '-fdump-tree-gimple=-', '-c', work / 'count.c', '-o', '/dev/null'], cwd=work)
        out['gimple'] = [l.strip() for l in gimple.split('\n') if 'if (i <= 10)' in l]
    if shutil.which('clang'):
        for opt in ('-O0', '-O2'):
            ir = run(['clang', opt, '-S', '-emit-llvm', '-o', '-', work / 'count.c'], cwd=work)
            body = ir[ir.index('define '):]
            body = body[:body.index('\n}') + 2].split('\n')
            keep = []
            for i, l in enumerate(body):
                t = re.sub(r',?\s*!llvm\.loop !\d+', '', l.split(';')[0]).rstrip()
                if opt == '-O0' and re.search(r'icmp sle i32 %\d+, 10$', t):
                    keep = [body[i - 1].strip(), t.strip(), re.sub(r',?\s*!llvm\.loop !\d+', '', body[i + 1]).strip()]
                if opt == '-O2' and (re.search(r'= phi i32 \[ 1, %0 \]', t) or re.search(r'add nuw nsw i32 %\d+, 1$', t)
                                     or re.search(r'icmp eq i32 %\d+, 11$', t) or (keep and t.strip().startswith('br i1') and len(keep) == 3)):
                    keep.append(t.strip())
            out[f'llvm {opt}'] = keep
    return out


def record():
    repos = pins()
    ops, regs, jumps = isa(repos)
    files = build(repos)
    source = files['source'].read_text(encoding='utf-8')
    src_lines = source.split('\n')
    line_text = src_lines[LINE - 1]

    # tokens: the file's, then the line's
    tokens = place_tokens(read_tokens(files['tokens']), source)
    mine = [t for t in tokens if t['line'] == LINE]
    if [t['kind'] for t in mine] != ['WHILE', 'L_PARENTHESES', 'IDENTIFIER', 'LTE', 'NUMBER', 'R_PARENTHESES', 'L_BRACE']:
        raise Stop(f'line {LINE} is not `while (name <= number) {{`: {[t["kind"] for t in mine]}')
    first_tok = tokens.index(mine[0])

    # the tree: main's, and the while on the line
    tree = read_tree(files['tree'])
    fn = next(i for i, n in enumerate(tree) if n['kind'] == 'Function' and n['v'] == 'app_main')
    main_tree = subtree(tree, fn)
    w = next(i for i, n in enumerate(main_tree) if n['kind'] == 'While')
    loop = subtree(main_tree, w)
    shape_ = [(n['d'] - loop[0]['d'], n['text']) for n in loop[:5]]
    if shape_ != [(0, 'While'), (1, 'Binary: LTE'), (2, 'Identifier: i'), (2, 'Number: 10'), (1, 'Block')]:
        raise Stop(f'the while on line {LINE} is not While(Binary LTE(i, 10), Block): {shape_}')
    body = [n for n in loop[5:] if n['d'] == loop[0]['d'] + 2]
    decl = next(i for i, n in enumerate(main_tree) if n['kind'] == 'VarDecl')
    decl_tree = subtree(main_tree, decl)

    # the assembly of main and the part the line made
    masm = read_masm(files['masm'], 'app_main')
    ins = [m for m in masm if m['k'] == 'instr']
    at = next(i for i, m in enumerate(masm) if m['t'] == f'.loc {LINE}')
    cond = []
    for m in masm[at + 1:]:
        if m['k'] == 'label' and m['t'].startswith('b_L_while_body_'):
            break
        cond.append(m)
    want = [r'b_L_while_cond_\d+:', r"; load local 'i' into r2", r'mov r3, bp', r'addis r3, -4', r'load r2, r3', r'push r2',
            r'; load constant 10 into r3', r'movi r3, 10', r'pop r2', r'cmp r2, r3', r'jg b_L_while_end_\d+', r'jmp b_L_while_body_\d+']
    if len(cond) != len(want) or any(not re.fullmatch(p, m['t']) for p, m in zip(want, cond)):
        raise Stop(f'the condition of line {LINE} is not written the way the chapter reads it: {[m["t"] for m in cond]}')
    n = re.search(r'(\d+)$', cond[0]['t'][:-1]).group(1)
    labels = {k: f'b_L_while_{k}_{n}' for k in ('cond', 'body', 'end')}
    back = next(i for i, m in enumerate(masm) if m['t'] == f'jmp {labels["cond"]}')
    if masm[back + 1]['t'] != f'{labels["end"]}:':
        raise Stop('the jump back to the condition is not followed by the end label')

    # myas: every instruction line is one parsed line of the report, `movi rX, label` two
    program = read_program(files['report'])
    obj = read_object(files['object'])
    text = obj['text']
    words, p = [], 0
    for mi, m in enumerate(masm):
        if m['k'] != 'instr':
            continue
        parts = [m['t']]
        mm = re.fullmatch(r'movi? (r\d), ([A-Za-z_]\w*)', m['t'])
        if mm and not re.fullmatch(r'r\d|pc|sp|bp|sr|lr', mm.group(2)):
            parts = [f'lui {mm.group(1)}, {mm.group(2)}', f'addis {mm.group(1)}, {mm.group(2)}']
        m['w'] = []
        for part in parts:
            if program[p] != part:
                raise Stop(f'myas read {program[p]!r} where the assembly has {part!r}')
            off = 4 * len(words)
            word = int.from_bytes(text[off:off + 4], 'big')
            if ops.get(word >> 26) != part.split(' ')[0]:
                raise Stop(f'the word at {off:#x} is {ops.get(word >> 26)}, the assembly says {part}')
            fmt = shape(part)
            m['w'].append(len(words))
            words.append({'off': off, 'w': word, 'asm': part, 'f': fmt, 'fields': fields(word, fmt, ops, regs), 'm': mi})
            p += 1
    if 4 * len(words) != len(text):
        raise Stop(f'the object has {len(text)} bytes of text, the assembly makes {4 * len(words)}')
    syms = {s['name'].split('-[')[0]: s for s in obj['symbols']}
    lab = {k: syms[v]['offset'] for k, v in labels.items()}
    relocs = [{'off': r['offset'], 'sym': r['symbol_name'].split('-[')[0], 'type': r['type'], 'sec': r['section']} for r in obj['relocs']]
    type_names = {0: 'ABSOLUTE', 1: 'RELATIVE', 2: 'WORD32', 3: 'HI21', 4: 'LO11'}
    for r in relocs:
        r['type'] = type_names.get(r['type'], str(r['type']))
    funcs, rows = obj['debug']
    debug_rows = [{'off': off, 'line': line, 'cost': cost} for off, _file, line, cost in rows]
    cond_words = [x for x in words if lab['cond'] <= x['off'] < lab['body']]
    if any(r['off'] in [x['off'] for x in cond_words] for r in relocs if r['sec'] == 0):
        raise Stop(f'a word of line {LINE} has a hole for the linker')
    for x in words:
        if x['f'] == 'L':
            x['to'] = x['off'] + int(x['fields'][1][4])
            x['toName'] = next((k for k, v in syms.items() if v['offset'] == x['to'] and v['section'] == 0 and v['type'] == 1), None)
            x['hole'] = next((r['sym'] for r in relocs if r['off'] == x['off'] and r['sec'] == 0), None)
        if x['f'] == 'RL':
            x['hole'] = next((r['sym'] for r in relocs if r['off'] == x['off'] and r['sec'] == 0), None)

    # the linked program: where main landed, the line table, and the holes filled
    base, ltext = linked_text(files['linked'])
    symbols = read_map(files['map'])
    main_at = symbols['app_main']
    linked = [int.from_bytes(ltext[main_at - base + x['off']:main_at - base + x['off'] + 4], 'big') for x in words]
    for x, lw in zip(words, linked):
        x['lw'] = lw
        if lw != x['w'] and not x.get('hole'):
            raise Stop(f'the word at {x["off"]:#x} changed in linking without a hole: {x["w"]:#x} → {lw:#x}')
    table = [r for r in read_lines(files['lines']) if r['file'].endswith('/user/apps/count.mln')]
    main_end = main_at + len(text)

    # gcc and clang
    cc = c_compilers()
    ir = c_ir()

    doc = {
        'title': 'コンパイラ：count.mln の 11 行目が語になるまで',
        'date': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
        'sources': sources(repos, '', MLC, MYAS, LINKER, 'system/MyOS', 'runtime/MyEmulator'),
        'toolchainAtPins': check_toolchain(repos),
        'code': cut(EXCERPTS, repos),
        'line': {'no': LINE, 'text': line_text, 'tokens': [{k: t[k] for k in ('kind', 'v', 'col', 'len')} for t in mine], 'firstToken': first_tok},
        'src': {'first': 9, 'lines': src_lines[8:24], 'bytes': len(source.encode('utf-8')), 'count': len(src_lines) - (1 if source.endswith('\n') else 0)},
        'tokens': {'count': sum(1 for t in tokens if t['kind'] != 'EOT'),
                   'chain': [{'kind': t['kind'], 'v': t['v'], 'line': t['line']} for t in tokens if t['line'] and 9 <= t['line'] <= LINE]},
        'tree': {'lines': len(tree), 'main': [[n['d'] - main_tree[0]['d'], n['text']] for n in main_tree],
                 'loop': [[n['d'] - loop[0]['d'], n['text']] for n in loop], 'body': [n['text'] for n in body],
                 'decl': [[n['d'] - decl_tree[0]['d'], n['text']] for n in decl_tree]},
        'chain': dict(zip(('down', 'right'), parse_chain(repos))),
        'lexer': dict(zip(('ops', 'words'), lexer_tables(repos))),
        'passes': passes(repos),
        'codes': {k: v for k, v in codes(repos).items() if k in ('UNDEFINED_IDENTIFIER', 'INVALID_BINARY_OPERANDS', 'INVALID_CONDITION_TYPE', 'MOVE_IN_LOOP')},
        'masm': [{k: m[k] for k in ('t', 'k', 'w') if k in m} for m in masm],
        'masmLines': len(masm), 'loopAt': at, 'backAt': back, 'labels': labels, 'labelOff': lab,
        'words': words, 'relocs': relocs, 'debugRows': debug_rows,
        'objSize': {'text': len(text), 'data': len(obj['data'])},
        'dataWords': [int.from_bytes(obj['data'][i:i + 4], 'big') for i in range(0, len(obj['data']) - 3, 4)],
        'isa': {'ops': {str(k): v for k, v in sorted(ops.items())}, 'regs': regs, 'jumps': jumps},
        'linked': {'base': base, 'main': main_at, 'end': main_end, 'table': [r for r in table if main_at <= r['a'] < main_end],
                   'callees': {k: v for k, v in symbols.items() if k.startswith('ulib_')}},
        'cc': cc, 'ir': ir,
    }
    OUT.mkdir(exist_ok=True)
    # paths are written relative to the checkout (.masm's .func and the line table name files absolutely)
    text = json.dumps(doc, ensure_ascii=False, separators=(',', ':')).replace(str(ROOT) + '/', '')
    (OUT / 'chapter.json').write_text(text, encoding='utf-8')
    off = [k for k, v in doc['toolchainAtPins'].items() if not v]
    print(f"wrote {(OUT / 'chapter.json').relative_to(ROOT)}: {len(doc['code'])} excerpts, {doc['tokens']['count']} tokens, "
          f"{len(ins)} instructions, {len(words)} words, {len(relocs)} holes, line {LINE}: {len(cond_words)} words"
          + (f'; NOT at the pinned commit: {", ".join(off)}' if off else ''))


if __name__ == '__main__':
    try:
        record()
    except Stop as e:
        sys.exit(f'record.py: {e}')
