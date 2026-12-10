# Tinkering tools

Silicon Sandbox is built for poking at a running computer. This page walks through every
tool. Open the prebuilt computer from the start menu to follow along.

The tools live in the **dock** under the board: **Code** (<kbd>E</kbd>), **Analyzer**
(<kbd>L</kbd>), **Debug** and **Problems**. Drag the dock's top edge to resize it. Tabs keep
their state when you switch away, so the editor's undo history and the analyzer's
recording survive.

## Probe (<kbd>P</kbd>)

Pick the probe in the top bar (or press <kbd>P</kbd>) and click any wire or pin. A small
flag pins a live readout to that spot: `1`, `0`, a bus value such as `3A`, `Z` when nothing
drives the wire, or `?` when two parts fight over it. Click more wires to add more probes;
<kbd>Esc</kbd> puts the probe down. The **Debug** tab lists every probe, with a button to
record it in the logic analyzer.

Selecting a wire with the normal pointer shows the same live value in the Inspector, under
**Tinker**.

## Scissors (<kbd>K</kbd>)

Click a wire to cut it, even while the machine runs, and watch what breaks. Cutting the
data bus to the RAM, the clock line or the CPU's power each fails in its own way. Undo
(<kbd>Ctrl</kbd>+<kbd>Z</kbd>) joins the wire again.

## Code editor (<kbd>E</kbd>)

Write SS-8 assembly for any ROM or RAM chip on the board ([the language](ISA.md#assembly-language)).

- **Program for** picks the chip. The editor opens with the program saved in that chip, or
  a disassembly of its bytes if it has no source.
- **Examples** loads one of ten example programs: hello world on the terminal, an LED
  counter, an adder, multiplication, a keyboard echo, Fibonacci numbers, a pixel sprite, a
  bouncing pixel, a melody and a small catching game.
- The gutter shows each line's address and machine-code bytes. Errors and warnings appear
  under the line, in plain language.
- **Load into ROM** writes the bytes into the ROM chip. It's one undoable edit, saved with
  the board. For a RAM chip the button is **Write to RAM**, which writes straight into the
  running memory.
- Click a line's address in the gutter to set a breakpoint there. While the machine is
  paused, the line the CPU is about to run is highlighted.
- If the CPU has custom microcode, the editor assembles with _its_ instructions, so the ones
  you invent in the Microcode Lab work at once.

## Logic analyzer (<kbd>L</kbd>)

Records chosen wires over time, like the instrument on an engineer's bench.

- **CPU buses** adds the clock, address bus, data bus and control lines in one go. Or pick
  any signal from the menu, or select a wire and press **Record** in the Inspector.
- Single wires draw as high and low lines; buses draw as boxes with their value written
  inside. A dotted line means floating (nothing drives it), hatching means unknown.
- Scroll to zoom, drag to pan, or use the arrow keys, <kbd>+</kbd> <kbd>-</kbd>,
  <kbd>Home</kbd> and <kbd>End</kbd>. **Follow** keeps the newest samples in view.
- Click to drop a cursor. The readouts then show every signal's value at the cursor, the
  time between the cursor and the pointer, and the matching frequency.
- Gaps (when the recording couldn't keep up at very high speeds) are hatched, never faked.

## Debugger

The **Debug** tab shows the CPU's registers and flags and the next instruction it will run.

**Watches** are expressions evaluated live:

| You type         | It shows                            |
| ---------------- | ----------------------------------- |
| `a`, `pc`, `sp`  | a register                          |
| `z`, `c`, `n`    | one flag, 0 or 1                    |
| `[0x80]`         | the byte in memory at 0x80          |
| `[count]`        | the byte at a label of your program |
| `[b + 1]`, `a*2` | arithmetic on any of these          |
| `a == 5 && c`    | comparisons, 1 for true             |

**Breakpoints** pause the machine:

- **At address:** before the instruction at an address or label runs (`0x1A`, `loop`).
- **On write:** when the CPU writes to a memory address (a watchpoint).
- **On instruction:** before any instruction of one kind runs, such as every `OUT`.
- **On condition:** when an expression turns true, such as `[count] == 10`. It's checked
  after every instruction and only fires when the condition _changes_ to true, so
  continuing doesn't stop again straight away.

Use **Step** (<kbd>S</kbd>) to run one instruction and **Step back** (<kbd>B</kbd>) to
rewind one. A notice above the board explains why the machine stopped.

## Problems and chaos

The **Problems** tab lists everything wrong with the board, worst first: a missing clock,
two chips answering the same address, an overloaded power supply, a part fighting for a bus.
Click one to show the parts involved.

The chaos tools break the machine on purpose:

- **Cosmic ray** flips one random bit in a RAM chip or a CPU register, as real particles
  from space occasionally do.
- **Flip a bit** flips the bit you choose in a register or a RAM address.
- **Stick a wire** jams one bit of a wire at 0 or 1, like a short circuit. Stick bit 0 of
  the data bus at 1 and every `NOP` (0x00) reads as `HLT` (0x01): the CPU stops dead, and
  the diagnostics explain why. A stuck bit stays broken while you edit, until you press
  **Repair** (or **Repair all**). You can also break a selected wire from the Inspector.
- **Overclock** runs the clock at 4 MHz, faster than the parts can keep up with.
- You can also delete a part while the machine runs: pull the RAM and watch the program
  read 0xFF from empty space.

## Microcode Lab

Select the CPU and press **Microcode Lab** in the Inspector. Every instruction is a list of
micro-steps: one step is one clock cycle, where one register drives the CPU's internal bus,
others latch the value, and the counters count. The Lab shows the fetch sequence, the
interrupt sequence and every instruction with its cycle count.

- Edit a step by toggling its signals, picking the ALU operation and the ALU's second
  input, or adding a condition (run this step only if a flag is set). Or type the steps as
  text, one step per `|`: `PCO MARI | MEMO II PC+`.
- **New instruction** takes a free opcode. Give it a syntax such as `INC`, `ADD3 #n` or
  `SWAP`, and steps such as `ALU=INC ALUO AI FU END`. **Apply** saves it into the CPU (one
  undoable edit) and the code editor accepts it immediately.
- Break instructions on purpose: remove `PC+` from `LDI` and the CPU runs its operand as
  the next instruction.
- **Checks** explains problems as you edit: two registers driving the bus at once, a latch
  with nothing driving it, clashing opcodes, and operand bytes the PC never skips past.
- **Reset to default** brings back the standard SS-8 instruction set.

The microcode is saved inside the CPU part, so it travels with the board and share links.
See [the instruction set](ISA.md) for the signals and the default instructions.

## Without a mouse

Everything in the sandbox works from the keyboard:

- **Add a part:** type its name in the drawer's search box (**Find a part…**) and press
  <kbd>Enter</kbd> to put the best match in the middle of the view.
- **Pick a part:** <kbd>[</kbd> and <kbd>]</kbd> visit the parts one by one; the arrow keys
  move the selection (hold <kbd>Shift</kbd> for bigger steps) and <kbd>Delete</kbd> removes it.
- **Change it:** <kbd>Enter</kbd> moves into the Inspector, with the part's settings and pins.
- **Wire it:** every pin in the Inspector has a plug button. Press it to start a wire (the pin
  is marked on the board), pick another part with <kbd>[</kbd> or <kbd>]</kbd>, press
  <kbd>Enter</kbd>, and press the plug of the pin to connect. <kbd>Esc</kbd> cancels.
- **Run it:** <kbd>R</kbd> runs and pauses, <kbd>S</kbd> steps, <kbd>M</kbd> micro-steps,
  <kbd>B</kbd> steps back. <kbd>P</kbd> and <kbd>K</kbd> pick up the probe and the scissors,
  <kbd>E</kbd> <kbd>L</kbd> <kbd>H</kbd> <kbd>W</kbd> open the code editor, the analyzer, the
  Field Guide and "What's happening?". These work wherever the focus is, except while typing.
