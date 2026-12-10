PYTHON ?= python3
QA_DIR := qa

# Test runs keep scratch files out of /tmp, which is memory on this machine.
export TMPDIR ?= $(CURDIR)/build/tmp
$(shell mkdir -p $(TMPDIR))

.PHONY: help run system build system-build screenshot readme readme-check kernel kernel-build emulator qa test qa-no-build \
	qa-compiler qa-assembler qa-linker qa-heap qa-serial-rx qa-scheduler qa-dom qa-graphics \
	mlc-test as-test linker-test serial-rx-test dom-test dom-tester-test apps-test framework-test net-test run-net dom-inspect font profile profile-tools profile-diff bench bench-save clean-qa \
	unused-exports check lsp-check atlas atlas-check atlas-trace atlas-pages atlas-publish

help:
	@printf '%s\n' \
		'Targets:' \
		'  make run              Build and run the full system' \
		'  make run-net          Build and run two machines wired by MyNet: windows A 10.0.0.1 and B 10.0.0.2 (ARGS="--headless --seconds N")' \
		'  make build            Build system images without running the emulator' \
		'  make screenshot       Build, boot headless and save the desktop as build/screenshot.png (OUT=path to change)' \
		'  make readme           Refresh readme.md code snippets and docs/images screenshots (needs make build)' \
		'  make readme-check     Fail if readme.md code snippets no longer match their source files' \
		'  make font             Regenerate system/MyOS/src/ui/font_sans.mln from a system TTF (tools/gen_font.py)' \
		'  make kernel           Build and run the kernel ROM path' \
		'  make qa               Run all QA suites' \
		'  make qa-compiler      Run compiler QA suite' \
		'  make qa-assembler     Run assembler QA suite' \
		'  make qa-linker        Run linker QA suite' \
		'  make qa-heap          Run kernel heap QA suite' \
		'  make qa-serial-rx     Run serial RX QA suite' \
		'  make qa-scheduler     Run scheduler QA suite' \
		'  make qa-dom           Run DOM lowering and hit-dispatch QA suites' \
		'  make qa-graphics      Run the graphics primitives (DMA2D) and input-queue QA suites' \
		'  make dom-tester-test  Build the system image and run the headless MyDOMTester E2E test' \
		'  make framework-test   Build the system image and run the app framework E2E test' \
		'  make net-test         Build the system image and run the network E2E test: two machines, a Python peer (frames, a flood), a boot with no network' \
		'  make dom-inspect      Dump the live DOM tree (ARGS="--watch" to follow changes, needs make build first)' \
		'  make profile          Profile the boot up to the first idle and report (TOP=n for more rows)' \
		'  make profile SOURCE=fs/fs.unsafe.mln  Show that file from the last profile with the cost of each line' \
		'  make profile-diff     Compare the last two profiles by function (TOP=n for more rows)' \
		'  make bench            Measure the e2e programs and compare with qa/baselines (TOP=n for more rows)' \
		'  make bench-save       Measure the e2e programs and make that the baseline' \
		'  make ui-bench         Measure the desktop (drag, type, hover) and compare with qa/baselines' \
		'  make ui-bench-save    Measure the desktop and make that the baseline' \
		'  make unused-exports   Report exports nothing references (ARGS="--write-allow" to rewrite the allowlist)' \
		'  make check            Report parse and semantic errors in every .mln (FILE=path for one file or directory)' \
		'  make lsp-check        Report what the language server shows, checked against the compiler (FILE=path to narrow)' \
		'  make atlas            Build the document map from docs/atlas into build/atlas (index.html, film/ per flow)' \
		'  make atlas-check      Report where docs/atlas no longer matches the code' \
		'  make atlas-trace      Record one UI request in the emulator for the map (docs/atlas/traces)' \
		'  make atlas-pages      Record what the map'"'"'s hand-drawn pages show (docs/atlas/pages/*/data)' \
		'  make atlas-publish    Build the map as HEAD has it, publish it as a set and check each page names that commit (PRUNE=1: trash the pages it no longer makes)' \
		'' \
		'Pass script options with ARGS="...".'

# `system` and `system-build` are other names for `run` and `build`. They
# depend on them rather than share their recipe, so that `make run system`
# builds and runs once, not twice.
run:
	$(PYTHON) $(QA_DIR)/runners/run_system.py $(ARGS)

system: run

build:
	$(PYTHON) $(QA_DIR)/runners/run_system.py --no-run $(ARGS)

system-build: build

OUT ?= build/screenshot.png
screenshot:
	$(PYTHON) $(QA_DIR)/runners/run_system.py --screenshot $(OUT) $(ARGS)

# readme.md media: code blocks are copied from the files they name and the
# screenshots are taken by driving the desktop (tools/readme_media.py).
readme:
	$(PYTHON) tools/readme_media.py $(ARGS)

readme-check:
	$(PYTHON) tools/readme_media.py --check

font:
	$(PYTHON) tools/gen_font.py $(ARGS)

kernel:
	$(PYTHON) $(QA_DIR)/runners/run_kernel.py $(ARGS)

kernel-build:
	$(PYTHON) $(QA_DIR)/runners/run_kernel.py --no-run $(ARGS)

emulator:
	$(MAKE) -C runtime/MyEmulator

qa test:
	$(PYTHON) $(QA_DIR)/tests/test-all.py $(ARGS)

qa-no-build:
	$(PYTHON) $(QA_DIR)/tests/test-all.py --no-build $(ARGS)

qa-compiler:
	$(PYTHON) $(QA_DIR)/tests/test-all.py compiler $(ARGS)

qa-assembler:
	$(PYTHON) $(QA_DIR)/tests/test-all.py assembler $(ARGS)

qa-linker:
	$(PYTHON) $(QA_DIR)/tests/test-all.py linker $(ARGS)

qa-heap:
	$(PYTHON) $(QA_DIR)/tests/test-all.py heap $(ARGS)

qa-serial-rx:
	$(PYTHON) $(QA_DIR)/tests/test-all.py serial-rx $(ARGS)

qa-scheduler:
	$(PYTHON) $(QA_DIR)/tests/test-all.py scheduler $(ARGS)

qa-process:
	$(PYTHON) $(QA_DIR)/tests/test-all.py process $(ARGS)

qa-dom:
	$(PYTHON) $(QA_DIR)/tests/test-all.py dom dom-hit $(ARGS)

qa-graphics:
	$(PYTHON) $(QA_DIR)/tests/test-all.py graphics input-queues $(ARGS)

mlc-test:
	$(PYTHON) $(QA_DIR)/tests/test-all.py compiler $(ARGS)

as-test:
	$(PYTHON) $(QA_DIR)/tests/test-all.py assembler $(ARGS)

linker-test:
	$(PYTHON) $(QA_DIR)/tests/test-all.py linker $(ARGS)

serial-rx-test:
	$(PYTHON) $(QA_DIR)/tests/test-all.py serial-rx $(ARGS)

dom-test:
	$(PYTHON) $(QA_DIR)/tests/test-all.py dom dom-hit $(ARGS)

# MYOS-004: headless UI automation E2E test (MyDOMTester), distinct from
# dom-test's compiler-level DOM lowering/hit-dispatch suites above -- this
# drives a real running kernel over myemu --control-stdio and asserts on the
# live DOM/accessibility tree. Builds the system image first (--no-run also
# writes disk.img, not just the two .mbin files -- see run_system.py) rather
# than reusing `make build`, since ARGS there would otherwise leak into both
# steps.
dom-tester-test:
	$(PYTHON) $(QA_DIR)/runners/run_system.py --no-run --headless
	$(PYTHON) system/MyOS/tests/dom_click_test.py

apps-test:
	$(PYTHON) $(QA_DIR)/runners/run_system.py --no-run --headless
	$(PYTHON) system/MyOS/tests/apps_e2e_test.py

framework-test:
	$(PYTHON) $(QA_DIR)/runners/run_system.py --no-run --headless
	$(PYTHON) system/MyOS/tests/app_framework_test.py

# The network end to end (system/MyOS/tests/net_e2e_test.py): two machines
# that ping each other and trade datagrams; then the script itself as one
# machine's peer, with frames byte for byte, broken frames, a burst and a
# flood the machine must keep running through; then a boot with no network.
net-test:
	$(PYTHON) $(QA_DIR)/runners/run_system.py --no-run --headless
	$(PYTHON) system/MyOS/tests/net_e2e_test.py $(ARGS)

# Two machines wired together by MyNet, each in its own window, on fresh
# copies of the disk (qa/runners/run_net_pair.py): A is 10.0.0.1 on
# 127.0.0.1:9001, B 10.0.0.2 on 127.0.0.1:9002, captures in build/net.
run-net:
	$(PYTHON) $(QA_DIR)/runners/run_system.py --no-run
	$(PYTHON) $(QA_DIR)/runners/run_net_pair.py $(ARGS)

# Read-only DOM inspector using the automation bridge. It does not rebuild.
dom-inspect:
	$(PYTHON) -m system.MyOS.tests.mydomtester.inspect $(ARGS)

# Instruction profiles (tools/MyProfiler). build/profile keeps the last two boots
# and the e2e table, so none of these take a file name. `make build` does not
# rebuild the toolchain, and measuring an old compiler would compare nothing, so
# whatever measures rebuilds it first.
MYPROFILER := $(PYTHON) tools/MyProfiler/myprofiler.py
TOP_FLAG = $(if $(TOP),--top $(TOP))

profile-tools:
	$(MAKE) -C toolchain/MyLangCompiler mlc
	$(MAKE) -C toolchain/MyAssembler
	$(MAKE) -C toolchain/MyLinker
	$(MAKE) -C runtime/MyEmulator

ifdef SOURCE
profile:
	$(MYPROFILER) annotate $(SOURCE)
else
profile: profile-tools
	$(PYTHON) $(QA_DIR)/runners/run_system.py --no-run --headless
	$(MYPROFILER) system
	$(MYPROFILER) report $(TOP_FLAG)
endif

profile-diff:
	$(MYPROFILER) diff $(TOP_FLAG)

bench: profile-tools
	$(MYPROFILER) bench
	$(MYPROFILER) bench-diff $(TOP_FLAG)

bench-save: profile-tools
	$(MYPROFILER) bench qa/baselines/e2e-instructions.json

# What the desktop's interactions cost (drag, type, hover), against the
# baseline: guest instructions per frame painted and per event handled.
ui-bench: profile-tools
	$(PYTHON) $(QA_DIR)/runners/run_system.py --no-run --headless
	$(MYPROFILER) ui-bench
	$(MYPROFILER) ui-bench-diff

ui-bench-save: profile-tools
	$(PYTHON) $(QA_DIR)/runners/run_system.py --no-run --headless
	$(MYPROFILER) ui-bench qa/baselines/ui-bench.json

# The document map (tools/MyAtlas). docs/atlas holds the text; MyAtlas checks it
# against the code and builds one page from it. The trace is a recorded run the
# page can play back; MyProfiler records it.
MYATLAS := $(PYTHON) tools/MyAtlas/myatlas.py --root .

atlas:
	$(MYATLAS) build build/atlas/index.html

atlas-check:
	$(MYATLAS) check

atlas-trace: profile-tools
	$(PYTHON) $(QA_DIR)/runners/run_system.py --no-run --headless
	$(MYPROFILER) trace --out docs/atlas/traces/ui-request.json --title 'Editor で「x」を打った 1 回' --quiet

atlas-pages: profile-tools
	$(PYTHON) $(QA_DIR)/runners/run_system.py --no-run --headless
	$(PYTHON) docs/atlas/pages/record.py
	for recorder in docs/atlas/pages/*/record.py; do $(PYTHON) $$recorder || exit 1; done

# Publishing builds from HEAD, not the working tree, so pages still being written and
# changes not committed stay out (docs/atlas/publish.py). ATLAS_URL takes a page as the
# set's top page; PRUNE=1 moves the set's pages this build no longer makes to the trash.
atlas-publish:
	$(PYTHON) docs/atlas/publish.py $(if $(ATLAS_URL),--url $(ATLAS_URL)) $(if $(PRUNE),--prune)

unused-exports:
	$(MAKE) -C toolchain/MyLangCompiler mlc
	$(PYTHON) $(QA_DIR)/tools/unused_exports.py $(ARGS)

check:
	@$(MAKE) -s -C toolchain/MyLangCompiler mlc
	@$(PYTHON) $(QA_DIR)/tools/mln_check.py $(FILE) $(ARGS)

lsp-check:
	@$(MAKE) -s -C toolchain/MyLangCompiler mlc syntax-check
	@$(PYTHON) $(QA_DIR)/tools/lsp_check.py $(FILE) $(ARGS)

clean-qa:
	rm -rf $(QA_DIR)/outputs
