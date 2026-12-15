# The course 「MyComputer で学ぶ コンピュータのしくみ」

A course for software engineers who want to learn how a computer works, end to end, by reading MyComputer: a CPU
(emulated, also in Verilog), a kernel, an OS with a UI, apps, and the toolchain that builds them, all written here.
The reader can program, and knows OS and compiler internals only from a class or so.

Each chapter is a page in the atlas set (`docs/atlas/pages/learn-<slug>/`, published by `make atlas-publish`) and
answers one question by following **one real event** through **the real code**, with numbers from **a recorded run**.

| Ch | Page | Question | The event it follows (suggested) |
|---|---|---|---|
| 1 | learn-overview | キーを 1 つ押すと何が起きるか（全体像） | x typed into the Editor, across every layer, to the pixels |
| 2 | learn-cpu | CPU は 1 命令をどう実行するか | the first instructions after power-on, register by register |
| 3 | learn-boot | 電源から最初のアプリが動くまで | the boot run: firmware → kernel → OS → the desktop |
| 4・5 | learn-interrupts | 割り込みとスレッド | the timer interrupt that gave the CPU to the Editor (done: the model) |
| 6 | learn-memory | メモリ：番地は誰のものか | one address translated through the page tables |
| 7 | learn-syscalls | アプリはどう OS に頼むか | one syscall of the Editor, from the SDK to iret |
| 8 | learn-requests | 要求と返事：プロセスどうしのやりとり | the Editor's request that put * in its title, and the reply |
| 9 | learn-screen | 画面：DOM から画素まで | x going from a DOM text node to the screen's pixels |
| 10 | learn-files | ファイル：ディスクの上のファイル | one file read from disk.img, block by block |
| 11 | learn-compiler | コードが機械語になるまで | one line of count.mln through every stage of mlc |
| 12 | learn-build | 組み立てと読み込み：.mbin ができて動き出すまで | count.mbin: assembled, linked, put on disk, loaded, run |
| 13 | learn-network | ネットワーク：ping を 1 回打つと、2 台の機械のあいだで何が起きるか | `ping -c 1 10.0.0.2` from A to B: ARP, the echo, the card, the ring, the thread, and back |

## A chapter

`page.html` (the text), `page.js` (numbers and figures), `record.py` (writes `data/chapter.json`), `data/`.

The text scrolls on the left; the figure on the right stays and follows the step being read (on phones it sticks at
the top). The figure has ◀ ▶ and play. All of that is the course's (this folder); a chapter writes only its words,
its numbers and its figures.

**Outline, always in this order** (see learn-interrupts/page.html):

1. `<p class="kicker">`, `<h1>` (the chapter's name), `<p class="lead">`: the question and the one event, in 2–3 sentences.
2. `<ol class="points">`: what the reader will understand, 3 items, each a bold term and one sentence.
3. `<p class="prereq">`: what the reader must know already (point to earlier chapters).
4. Sections that follow the event: `<section class="sec" data-fig="NAME" data-title="見出し" id="sN">` with
   `<h2><span class="no">N</span>見出し</h2>` and `.step` blocks. One step is one thing that happens, 1–3 short
   paragraphs, with the code that does it: `<figure class="code" data-code="ID"></figure>` and
   `data-hl="ID::marker||marker;;ID2::marker"` on the step to light the lines containing a marker.
   6–9 sections, about 20–30 steps in all.
5. A section 「なぜこう作ったか」: the design choice and its cost, compared with xv6 (RISC-V) and Linux in a
   `table.cmp`. Say what is weak in MyComputer too, with a number from the run when there is one.
6. A section 「やってみる」 (`.task` blocks): commands the reader runs in this repository, each with **the real
   output** you got when you ran it (`pre.sh`, `pre.out`), and what to look for. At least one exercise changes
   one thing and shows the effect.
7. A section 「確かめる」: 4–6 questions as `<details><summary>…</summary><div class="ans">…</div></details>`,
   answered with the section to reread; then `.next` links (the films and places of the whole map that show the
   same thing, the previous and the next chapter).

Markup to start from:

```html
<body data-ch="6">
<!-- include: _course/bar.html -->
<main class="chapter">
<article class="text" id="text"> … </article>
<!-- include: _course/fig.html -->
</main>
<footer><h2>記録と、このページの作り方</h2><ul id="sources"></ul></footer>
<script type="application/json" id="page-data">__PAGE_DATA__</script>
<script>
__PAGE_SCRIPT__
</script>
```

with `<style>` starting `/* include: _course/course.css */` and then only this chapter's figure classes, and
`page.js` starting `// include: _course/course.js` and ending with
`course({ V, X, FIGS, map: '<place of the whole map>', sources: [...], minText: 11 })` (see course.js for what it
does). course.js declares these names in the page's scope, so a chapter must not declare them again: D, C, SVGNS,
fmt, nf, hex8, hex, bin, clamp, pct, REDUCED, el, LANGS, PARTS, renderCode, highlight, view, ctx2d, SANS, MONO,
kit, READY, holdUnready, course.

## Writing (Japanese)

- Plain, short sentences. One thing per step. A term is explained the first time it appears (in parentheses).
- Say what happens and why, with the real value: 「CPU は … 命令目に …」, not 「〜できます」 or 「〜しましょう」.
- Numbers in the text come from `V` (`<b data-n="name"></b>`), hex strings from `X` (`<span data-x="name">`),
  never typed by hand: when the run is recorded again, the text follows. `data-raw` prints a number without the
  thousands separator (an index such as 1023).
- Code names in `<code>`. No metaphors unless they explain something the code cannot.
- Every claim is checked against the code at the pinned commit, and every number against the run. If something
  cannot be recorded, the text says so (「記録には残らないので、コードから読んだ」).
- Point to other chapters by number (「くわしくは 6 章」) when a step touches their subject.

## Figures

Each section gets its own picture, designed for what that section explains: a timeline of who had the CPU, a stack
frame word by word, a register file, a 32-bit word's fields, a page table walk, a ring of slots, a block map, a
tree… Not one diagram of boxes and arrows for every section. The figure **plays the event**: what the step says
happens moves on the figure (`u` goes 0 → 1 over the step's motion; `k.span(u, a, b)` eases a part of it), with the
real values written on it. A figure gets `(k, g, step, u, secId)`: `k` is the kit sized to the panel (`k.w`, `k.h`;
see `kit()` in course.js), `g` the group to draw into, `step` the index of the step in its section.

- Colours only from the tokens (course.css): `--fig-bg`, `--fig-card`, `--fig-line`, `--fig-ink`, `--fig-dim`,
  `--fig-soft`, `--c-blue`, `--c-sky`, `--c-teal`, `--c-mint`, `--c-indigo`, `--c-lilac`, `--c-cyan`, `--c-coral`
  (coral only for "no", errors and what breaks), `--on-fill` for text on a pale fill and `--on-strong` on a
  strong one (classes `.on-fill`, `.on-strong`). A chapter that needs
  more colours defines tokens of its own in `:root` with dark values too. No other fixed colour.
- Text in the figure is at least 11px, short, never cut off or overlapping; keep long explanations in the text.
  `course({ minText: 11 })` floors every `k.text` at 11px (the phone's panel is only about 390×314).
- Draw for both a wide panel (~700×800) and a phone's (390 wide, ~360 high): measure `k.w`/`k.h` and lay out
  for each, as learn-interrupts does (compact forms when the panel is short).
- Shared classes for figures: `.h .dim .mono .big .callout .card .card.on .soft .ring .axis .arrow .f-* .s-*
  .on-fill`. Prefix this chapter's own classes (e.g. `mm-` for memory) so they never clash.

## record.py and the run

`record.py` writes `data/chapter.json` with `code` (excerpts) and `sources` (commits) plus whatever the figures and
the text need. Cut code with `excerpts.py` (this folder): from the commits the root pins, by markers, so the
excerpts follow the code and the recorder stops when a marker no longer matches. Every file in `data/` is
embedded in the page (JSON parsed, pictures as data: URLs), so keep raw runs out of it and keep only what the
page shows (a few hundred KB at most). Helper scripts a chapter's exercises use (like learn-memory's peek.py) live
in the chapter's folder; whatever they build goes under `build/`, never into the shared build's own files.

Ways to get real numbers (run them yourself first):

- Recordings already in the repo: `docs/atlas/pages/whole/data/films.json` (x typed into the Editor: who had the
  CPU, every interrupt, the title request's calls, the tick), `whole.json` (facts read from the code),
  `docs/atlas/pages/{boot,memory,disk,screen,paint,glyphs,compiler,cpu-time,kernel}/data` and their `record.py`,
  `docs/atlas/traces/`, `docs/atlas/flows/`.
- A trace of one key: `python3 tools/MyProfiler/myprofiler.py trace --out <scratch>/trace.json` (≈15 s; `--raw DIR`
  keeps the emulator's own log). `docs/atlas/pages/whole/record_films.py` shows how to drive the system yourself
  (mydomtester's `MyOS.launch`, then control requests: `trace.start {all, interrupts, limit, frames}`,
  `input.key.type`, `screen.next_frame`, `trace.stop`, `trace.write`, `memory.read`, `screen.screenshot`,
  `dom.snapshot`, `profile.reset`, `profile.write`).
- Instruction by instruction: `runtime/MyEmulator/target/release/myemu -i build/firmware_linked.mbin --disk <copy of
  build/disk.img> --headless --trace --step N` prints each instruction (PC, word, opcode, fields) and the registers
  after the N-th. Always run on a copy of disk.img (`cp --sparse=always`), never on build/disk.img.
- `build/*.mbin.map`, `.lines`, `*_tokens.txt`, `*_ast.txt`, `*.masm` are the build's own outputs.

## Checking a chapter

```sh
python3 docs/atlas/pages/learn-<slug>/record.py
python3 docs/atlas/pages/_course/preview.py learn-<slug>          # → build/course-preview/learn-<slug>.html
node docs/atlas/pages/_course/shot.js build/course-preview/learn-<slug>.html <scratch>/s                # every step, 1440×900
node docs/atlas/pages/_course/shot.js build/course-preview/learn-<slug>.html <scratch>/p --size 390x844 # a phone
node docs/atlas/pages/_course/shot.js build/course-preview/learn-<slug>.html <scratch>/d --dark
node docs/atlas/pages/_course/shot.js build/course-preview/learn-<slug>.html <scratch>/b --sandbox     # no origin, ▶ ◀ play
python3 tools/MyAtlas/myatlas.py --root . check
```

shot.js prints each step's figure title and how many code lines are lit, then every console warning: a number,
string, code id, marker or figure that is missing warns. A chapter is done when there are no warnings, every step's
figure reads well at all three sizes (look at the pictures), and the text, the figures and the code agree.

## Working in this checkout

Other sessions work in the same checkout. Write only in your chapter's folder (and your scratch directory). Do not
edit this folder, other pages, or any source; do not run `make build`, commit, or publish. An exercise that changes
code is tried in a copy (on /home, not /tmp, which is small) and the shared checkout is left untouched. Leave
`docs/atlas/pages/journey/` and `hardware/verilator` alone; they belong to other sessions.
