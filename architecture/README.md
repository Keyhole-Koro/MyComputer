# 📀 Computer Architecture Specification Document

**Version:** Draft 3.1
**Architecture:** 32-bit

---

## 1. 🧠 Word and Bus Widths

* **Word size:** 32 bits
* **Data bus width:** 32 bits
* **Address bus width:** 32 bits
* **Max addressable memory:** 4 GB (2³²)

---

## 2. 🫲 Register Set

| Name  | Width             | Purpose                                   |
| ----- | ----------------- | ----------------------------------------- |
| R0–R7 | 32-bit            | General-purpose registers                 |
| PC    | 32-bit            | Program Counter                           |
| SP    | 32-bit            | Stack Pointer                             |
| BP    | 32-bit            | Base Pointer (newly introduced)           |
| SR    | 8-bit             | Status Register (flags)                   |
| LR    | 32-bit            | Link Register: `call` puts the return address here |
| IR    | 32-bit (optional) | Instruction Register (used for debugging) |

* **Stack direction:** ☑ Down
* **Stack base address:** `0x7FFFFFFF`
* **Calls:** `call addr` puts the address of the next instruction in LR and jumps; a
  function returns with `mov pc, lr` (there is no `ret`). A function that calls
  others saves LR on the stack first (`push lr` ... `pop lr`).

---

## 3. 🧾 Instruction Set Architecture (ISA)

### 3.1 Instruction Format

* **Instruction length:** ☑ Fixed 32-bit
* **Encoding format(s):**

  * `6-bit opcode + 5-bit reg1 + 5-bit reg2 + 16-bit imm/unused` for `reg, reg` operations
  * `6-bit opcode + 5-bit reg + 21-bit imm` for `reg, imm21` and `reg, port`
  * `6-bit opcode + 26-bit imm` for control flow and jumps

### 3.2 Addressing Modes

* ☑ Immediate
* ☑ Direct
* ☑ Indirect (via register)
* ☑ Register

### 3.3 Instruction Categories

| Category      | Examples                         |
| ------------- | -------------------------------- |
| Data Movement | `mov`, `movi`, `load`, `store`   |
| Arithmetic    | `add`, `sub`, `mcp`              |
| Logic         | `and`, `or`, `xor`, `shl`, `shr` |
| Control Flow  | `jmp`, `jz`, `jnz`, `call`       |
| Stack         | `push`, `pop`                    |
| I/O           | `in`, `out`                      |
| Special       | `nop`, `halt`, `iret`            |

---

## 📉 Opcode Assignment Table

| Format         | Bits       |
| -------------- | ---------- |
| Opcode         | 6 bits     |
| Reg1 (if used) | 5 bits     |
| Reg2 (if used) | 5 bits     |
| Imm16–26       | 16–26 bits |

### 📅 Data Movement

---

| Mnemonic        | Opcode | Pattern      | Description                      |
| --------------- | ------ | ------------ | -------------------------------- |
| `mov r1, r2`    | `0x01` | `reg, reg`   | Copy r2 into r1                  |
| `movi r1, imm`  | `0x02` | `reg, imm21` | Load **zero-extended** immediate |
| `movis r1, imm` | `0x18` | `reg, imm21` | Load **sign-extended** immediate |
| `lui r1, imm`   | `0x25` | `reg, imm21` | r1 ← imm << 11: bits 31..11 of a word, the low 11 bits zero |
| `load r1, r2`     | `0x03` | `reg, reg`   | r1 ← mem\[r2]                    |
| `store r1, r2`     | `0x04` | `reg, reg`   | mem\[r1] ← r2                    |
| `loadb r1, r2`  | `0x1c` | `reg, reg` | r1 ← byte at mem\[r2] (zero-extend) |
| `storeb r1, r2` | `0x1d` | `reg, reg` | mem\[r1] ← lower byte of r2         |

A full 32-bit value takes two instructions: `lui r1, value >> 11` and then
`addis r1, value & 0x7FF`, whose immediate (0 to 2047) is never negative. The
assembler writes `movi r1, label` this way, so a label's address can be
anywhere in the address space; the linker fills in the two halves.

---

### ➕ **Arithmetic/Logic**

| Mnemonic      | Opcode | Pattern     | Description                    |
| ------------- | ------ | ----------- | ------------------------------ |
| `add r1, r2`  | `0x05` | `reg, reg`  | r1 ← r1 + r2                   |
| `sub r1, r2`  | `0x06` | `reg, reg`  | r1 ← r1 - r2                   |
| `cmp r1, r2`  | `0x07` | `reg, reg`  | Set flags for r1 - r2          |
| `and r1, r2`  | `0x08` | `reg, reg`  | Bitwise AND                    |
| `or r1, r2`   | `0x09` | `reg, reg`  | Bitwise OR                     |
| `xor r1, r2`  | `0x0a` | `reg, reg`  | Bitwise XOR                    |
| `shl r1`      | `0x0b` | `reg`       | Logical shift left             |
| `shr r1`      | `0x0c` | `reg`       | Logical shift right            |
| `addis r1, imm`| `0x19` | `reg, imm`  | r1 ← r1 + sign_extend(imm)     |


---

### ↺ **Control Flow**

| Mnemonic    | Opcode | Pattern | Description                       |
| ----------- | ------ | ------- | --------------------------------- |
| `jmp addr`  | `0x0d` | `imm26` | Unconditional jump                |
| `jz addr`   | `0x0e` | `imm26` | Jump if zero                      |
| `jnz addr`  | `0x0f` | `imm26` | Jump if not zero                  |
| `jg addr`   | `0x10` | `imm26` | Jump if greater (signed)          |
| `jl addr`   | `0x11` | `imm26` | Jump if less (signed)             |
| `ja addr`   | `0x12` | `imm26` | Jump if above (unsigned greater)  |
| `jb addr`   | `0x13` | `imm26` | Jump if below (unsigned less)     |
| `call addr` | `0x1b` | `imm26` | LR = the next instruction's address, jump to addr |

---

### 📦 **Stack**

| Mnemonic  | Opcode | Pattern | Description      |
| --------- | ------ | ------- | ---------------- |
| `push r1` | `0x14` | `reg`   | Push r1 to stack |
| `pop r1`  | `0x15` | `reg`   | Pop from stack   |

---

### 🌐 **I/O**

| Mnemonic       | Opcode | Pattern      | Description    |
| -------------- | ------ | ------------ | -------------- |
| `in r1, port`  | `0x16` | `reg, imm21` | Read from port |
| `out port, r1` | `0x17` | `imm21, reg` | Write to port  |

---

### 🛑 Special

| Mnemonic | Opcode | Pattern | Description    |
| -------- | ------ | ------- | -------------- |
| `halt`   | `0x3f` | —       | Stop execution |

### 🔒 **Atomic and checks**

| Mnemonic | Opcode | Pattern | Description |
| -------- | ------ | ------- | ----------- |
| `swp r1, r2` | `0x22` | `reg, reg` | Atomically swap r1 with mem\[r2]; r1 gets the old word |
| `cas r1, r2, r3` | `0x23` | `reg, reg, reg` | If mem\[r3] == r1 store r2; r1 gets the old word |
| `chk r1, imm21` | `0x24` | `reg, imm21` | Continue when r1 < imm (unsigned); otherwise r1 = `0x1BAD01`, r2 = address of the `chk`, then stop as `halt` does (a privilege violation in user mode). Used for array index checks. |

---

## 4. 🗘️ Memory Map

The physical map. How the kernel and processes use it (the kernel image, the
heap, the page-frame pool, each process's address space) is in
`docs/design/memory-layout.md`.

| Address Range           | Size    | Description            |
| ----------------------- | ------- | ---------------------- |
| `0x00000000–0x1FFFFFFF` | 512 MB  | RAM                    |
| `0x20000000–0x23FFFFFF` | 64 MB   | ROM                    |
| `0x24000000–0x240001FF` | 512 B   | I/O Registers (incl. IRQ vector, MMU and automation) |
| `0x24000200–0x2FFFFFFF` | ~192 MB | Reserved / Future use  |
| `0x30000000–0x30FFFFFF` | 16 MB   | VRAM (Framebuffer)     |
| `0x31000000–FFFFFFFF`   | ∼3.2 GB | Reserved / Future use  |

---

## 5. 🫳 Status Register (Flags)

| Flag | Bit | Meaning               |
| ---- | --- | --------------------- |
| I    | 0   | Enable interrupts     |
| C    | 1   | Carry/borrow occurred |
| Z    | 2   | Result was zero       |
| N    | 3   | Result was negative   |
| V    | 4   | Signed overflow       |
| U    | 5   | User mode (0 = kernel) |

Guest instructions writing SR require kernel mode. Page/access/privilege faults
save the faulting PC; SYSCALL saves the following PC. Internal IRQ entry and
IRET restore SR separately from guest register writes.

---

## 6. ↺ Control Flow

* **Jump types:** `JMP`, `JZ`, `JNZ`
* **Calls:** `CALL` sets LR to the next instruction's address; `mov pc, lr` returns. There is no `RET`.
* **PC as a register:** an instruction that names PC as an operand reads the address of the
  instruction after it, and one that writes PC (`mov pc, lr`, `pop pc`) jumps there.
* **Interrupt return:** `IRET` (restores PC and flags)

---

## 7. 🛯 Interrupt System

* **Interrupt types:**

  * ☑ Maskable (`ei`/`di`, SR bit 0)
* **Interrupt vector:**

  * Single 32-bit handler slot at `0x24000080` (all sources share one vector)
  * `0x24000084` = IRQ Cause register: bit0=timer, bit1=mouse, bit2=serial, bit3=SSD.
    bit4=syscall, bit5=page/access fault, bit6=privilege violation, bit7=keyboard,
    bit8=illegal instruction, bit9=automation request, bit10=network (frames
    entered MyNet's RX FIFO; raised at each device service point that queued one).
    Read to dispatch; write 1s to acknowledge (clear) the handled bits.
    Synchronous traps have a separate pending latch, bypass IE, and consume that
    latch on entry. Their cause bits do not repeatedly retrigger the trap.
* **Dispatch latency:** pending interrupts vector before the next instruction
  fetch (one-instruction latency, like real hardware)
* **Context saved on interrupt:**

  * ☑ PC
  * ☑ SR (flags; interrupts auto-masked until `iret` restores SR)
  * ☐ General registers (saved in software by the trampoline)

---

## 8. 🔌 I/O Interface

* **Method:** ☑ Memory-mapped
* **Address range:** `0x24000000–0x240001FF`
* **Standard Devices:**

| Device        | Address                 | Notes                              |
| ------------- | ----------------------- | ---------------------------------- |
| Serial (UART) | `0x24000000–0x24000005` | TX=`0x00` (W), RX=`0x04` (R, consumes a byte), LSR=`0x05` (bit0=data ready, bit5=TX empty). RX raises IRQ cause bit 2 |
| SSD           | `0x24000010–0x2400001C` | CMD=`0x10` (W: 1=read, 2=write), BLOCK=`0x14`, ADDR=`0x18`, STATUS=`0x1C` (R: 0=idle, 1=busy, 2=done, 0xFF=error). Asynchronous DMA: STATUS reads busy until the transfer completes, then IRQ cause bit 3 |
| 2D DMA        | `0x24000020–0x24000034`, `0x24000090–0x2400009C`, `0x240000B8–0x240000CC` | DEST=`0x20`, COLOR=`0x24`, WIDTH=`0x28`, HEIGHT=`0x2C`, STRIDE=`0x30`, SRC=`0x90`, SRC_STRIDE=`0x94`, COLOR2=`0x98`, RADIUS=`0x9C`, SPREAD=`0xB8`, CLIP X0–Y1=`0xC0–0xCC` (applied to every command; X1 <= X0 turns it off), CMD=`0x34` (W, runs it: 1=fill, 2=blend fill, 3=copy, 4=blend copy, 5=A8 mask, 6/7=vertical/horizontal gradient, 8=rounded rect, 9=its outline, 10=shadow) |
| Display       | `0x24000038`            | SWAP: write 1 to present the back buffer (double buffering) |
| Cursor        | `0x24000060–0x24000068` | X, Y, CTRL (bit0=visible). MyOS moves it from the mouse IRQ (`mouse.set_cursor_follower`), so it follows the pointer while a frame paints |
| Timeline      | `0x240001C0–0x240001CC` | LENGTH=`0x1C0`, then a name's address to BEGIN=`0x1C4`, END=`0x1C8` or MARK=`0x1CC`: spans and instants on the emulator's frame timeline (`myemu --timeline`). Ignored while no timeline is recorded |
| Display geometry | `0x240000D0–0x240000D4` | Read-only word WIDTH, HEIGHT in pixels; configured by `runtime/MyEmulator/config/hardware.conf` |
| Mouse         | `0x24000040–0x2400005C` | Live state: X=`0x40`, Y=`0x44`, BUTTONS=`0x48` (bit0=left). Event FIFO (64 deep, oldest dropped on overflow): COUNT=`0x4C`, EVT_X=`0x50`, EVT_Y=`0x54`, EVT_BTN=`0x58`, POP=`0x5C` (W). Each change raises IRQ cause bit 1 |
| Keyboard      | `0x240000A0–0x240000B0` | Event FIFO (64 deep): COUNT=`0xA0`, TYPE=`0xA4` (1=down, 2=up, 3=char), CODE=`0xA8`, MODS=`0xAC` (bit0=shift, bit1=ctrl, bit2=alt), POP=`0xB0` (W). Raises IRQ cause bit 7 |
| IRQ control   | `0x24000080–0x24000084` | VECTOR=`0x80` (single shared handler address), CAUSE=`0x84` (R to dispatch, write 1s to acknowledge) |
| Timer         | `0x24000088`            | Wall-clock tick (period from `--timer-interval`, default 1000 µs); raises IRQ cause bit 0. R: the clock, 256 units a tick (ticks so far in the high 24 bits, the part of the current tick in the low 8). W: a clock value; the ticks before it pass without an interrupt, and from it on every tick interrupts again (0 = every tick) |
| Network (MyNet) | `0x24000130–0x2400013C` | CMD=`0x130` (W: 1=TX, 2=RX, 3=MAC), STATUS=`0x134` (bit0=link up, bit1=RX ready, bit2=RX overrun, bit3=error; write 1s to clear bits 2–3), ADDR=`0x138` (physical RAM), LEN=`0x13C` (W: TX length or RX capacity; R: length of the head frame). Each command completes in its write; frames entering the RX FIFO (32 deep; a full FIFO drops the newest and sets RX overrun) raise IRQ cause bit 10. A frame is one UDP datagram to the peer given by `myemu --net-udp-bind/--net-udp-peer`; without them the link is down |

CPU MMIO words are aligned, except UART LSR at `0x24000005`. Byte access is
supported only for UART and automation registers. Unsupported widths and MMIO
instruction fetches fault. DMA buffers use validated physical RAM addresses and
never access MMIO or pass through the CPU MMU. See the
[execution contracts](../runtime/MyEmulator/docs/execution-contracts.md).

Text I/O Notes (Characters)
- Character size is 8 bits (1 byte).
- The serial RX register returns a single byte in the low 8 bits (ASCII 0x00–0x7F recommended); reading it consumes the byte.
- Serial TX consumes one byte per character; higher bits of writes are ignored.
- Use `loadb` and `storeb` for character memory access. `loadb` zero-extends the byte to 32 bits; `storeb` writes only the low 8 bits.
---

## 9. 🕹️ Boot & Reset Behavior

* **Reset vector address:** `0x20000000`
* **Boot sequence:**

  * ☑ Jump to reset vector
  * ☑ Clear registers
  * ☑ Enable interrupts

---

## 10. 🧱 Physical Implementation Notes

* **Technology:** CMOS (custom or discrete 4000 series)
* **Clock frequency:** ∼1–10 MHz (initial target)
* **Clock generation:** Crystal oscillator or RC timer
* **Reset circuit:** Push-button + capacitor + Schmitt trigger inverter
