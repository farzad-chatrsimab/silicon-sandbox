# Memory map and I/O ports

The SS-8 has two separate 256-byte spaces:

- **Memory space**, used by `LDA`, `STA`, instruction fetch and the stack.
- **I/O space**, used only by `IN p` and `OUT p`.

Every device has a **Base** address and a **Space** you can change in the inspector, so the
tables below are the defaults of the prebuilt computer, not fixed rules. If two devices
claim the same address, the board shows an _address overlap_ warning, and at run time both
answer and fight over the data bus (a _bus conflict_). An address nobody answers reads as
`0xFF`: the data bus floats high, as on many real machines.

## Memory space

| Address     | Device               | Notes                                                                       |
| ----------- | -------------------- | --------------------------------------------------------------------------- |
| `0x00–0x7F` | ROM (128 bytes)      | Your program. The CPU starts at `0x00`. Writes are ignored, with a warning. |
| `0x80–0xEF` | RAM (112 bytes)      | Variables and the stack. Contents are lost when the power goes off.         |
| `0xF0–0xF3` | Pixel display        | 32 × 32 pixels, 16 colours                                                  |
| `0xF4–0xF6` | Timer                |                                                                             |
| `0xF7`      | _(nothing)_          | Reads `0xFF`                                                                |
| `0xF8–0xFA` | Interrupt controller |                                                                             |
| `0xFB–0xFF` | _(nothing)_          |                                                                             |

The stack starts at `0xF0` and grows down: the first `PUSH` writes `0xEF`. A deep stack
eventually runs into your variables at the bottom of RAM.

### Pixel display (`0xF0`)

| Offset | Register | Read                         | Write                                                                                                     |
| ------ | -------- | ---------------------------- | --------------------------------------------------------------------------------------------------------- |
| 0      | `X`      | current X                    | column to draw at (0–31)                                                                                  |
| 1      | `Y`      | current Y                    | row to draw at (0–31)                                                                                     |
| 2      | `COLOR`  | the colour already at (X, Y) | plot a pixel of this colour (0–15) at (X, Y)                                                              |
| 3      | `CTRL`   | mode                         | `0x80 + c`: clear the screen to colour `c`; `0x00–0x7F`: mode bits (bit 0: X moves right after each plot) |

### Timer (`0xF4`)

The timer counts rising edges on its `CLK` pin downwards. When the count reaches 0 it
reloads and _expires_; with interrupts on, it raises its `INT` pin.

| Offset | Register | Meaning                                                                                                               |
| ------ | -------- | --------------------------------------------------------------------------------------------------------------------- |
| 0      | `COUNT`  | the current count                                                                                                     |
| 1      | `RELOAD` | the value it starts over from                                                                                         |
| 2      | `CTRL`   | bit 0: counting; bit 1: raise `INT` on expiry. Reading also shows bit 7 = expired. Any write acknowledges the expiry. |

### Interrupt controller (`0xF8`)

It collects rising edges on `IN0–IN3` and interrupts the CPU at the end of an instruction.

| Offset | Register | Meaning                                                                                                       |
| ------ | -------- | ------------------------------------------------------------------------------------------------------------- |
| 0      | `MASK`   | which inputs may interrupt (bit n = `INn`)                                                                    |
| 1      | `VECTOR` | handler table address: input n jumps to `VECTOR + 2·n` (room for a `JMP`)                                     |
| 2      | `STATUS` | read: bits 0–3 pending, bits 4–7 being handled. Write anything: _end of interrupt_, which allows the next one |

A handler typically looks like this:

```asm
handler: PUSH A
         PUSH F
         ; … do the work …
         STA 0xFA        ; end of interrupt
         POP F
         POP A
         RET
```

## I/O space

| Port   | Device            | Read                                                            | Write                                                                                                                  |
| ------ | ----------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `0x00` | Switches          | the 8 switches as a byte (a wired `D` pin overrides its switch) | —                                                                                                                      |
| `0x01` | Keyboard          | the oldest waiting key, or 0 if none (removes it)               | anything: clear the buffer                                                                                             |
| `0x02` | LEDs              | the value shown                                                 | 8 LEDs, bit 0 on the right                                                                                             |
| `0x03` | 7-segment display | the value shown                                                 | a byte, shown in hex, decimal or signed (in its settings)                                                              |
| `0x04` | Terminal          | always 1 (ready)                                                | an ASCII character at the cursor                                                                                       |
| `0x05` | Sound chip `NOTE` | the note                                                        | 0 = silence; 1–96 = semitones from C1 (49 = C5)                                                                        |
| `0x06` | Sound chip `CTRL` | the setting                                                     | bits 0–1 wave (0 square, 1 triangle, 2 pulse, 3 noise); bits 2–3 quietness (0 = loudest); bit 4 pluck (notes fade out) |
| `0x08` | Storage `BLOCK`   | the block                                                       | choose a block 0–15; the disk then needs time to seek                                                                  |
| `0x09` | Storage `OFFSET`  | the offset                                                      | byte within the block (0–15)                                                                                           |
| `0x0A` | Storage `DATA`    | the byte at BLOCK:OFFSET                                        | store a byte at BLOCK:OFFSET. Either way, OFFSET moves on by one                                                       |
| `0x0B` | Storage `STATUS`  | `0x80` while seeking (busy), `0x01` when ready                  | —                                                                                                                      |

### Terminal control characters

| Code    | Effect           |
| ------- | ---------------- |
| 8 (BS)  | backspace        |
| 10 (LF) | new line         |
| 12 (FF) | clear the screen |
| 13 (CR) | back to column 0 |

The terminal is 20 columns × 8 rows and scrolls when full.

### Keyboard codes

Letters, digits and punctuation arrive as ASCII. Special keys:

| Key       | Code                           |
| --------- | ------------------------------ |
| Enter     | 10                             |
| Backspace | 8                              |
| Escape    | 27                             |
| ↑ ↓ ← →   | `0x11`, `0x12`, `0x13`, `0x14` |

The keyboard holds up to 8 waiting keys; more are dropped, with a warning. Its `INT` pin
is high while keys are waiting: wire it to the interrupt controller for interrupt-driven
input.

## Storage

Storage is a slow "disk" of 16 blocks × 16 bytes. Unlike RAM, it keeps its contents with
the power off, and they are saved with the board. Wait for `STATUS` to stop showing busy
after choosing a block:

```asm
        LDI 3
        OUT 0x08        ; seek to block 3
wait:   IN 0x0B
        AND #0x80       ; still busy?
        JNZ wait
```

## Caches

A cache sits on the CPU's bus like a memory chip (default range `0x00–0xEF`) and is itself
the master of a second, slower bus (`A2`/`D2`/`C2`) where the real ROM and RAM live. It is
direct-mapped (default 8 lines of 4 bytes) and write-through: a hit is answered at once, a
miss costs wait states while the whole line is fetched, and writes always go to memory.
