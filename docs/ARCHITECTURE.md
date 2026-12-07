# Architecture

Silicon Sandbox is a static web app: Vite builds it, GitHub Pages serves it, and everything
runs in the browser. There is no server.

```
 ┌──────────────── main thread ────────────────┐        ┌──────── Web Worker ────────┐
 │ Svelte 5 UI (runes)                          │        │ engine (pure TypeScript)   │
 │  canvas board · inspector · editors · panels │ typed  │  compile → Machine → run   │
 │  commands (undo/redo) · persistence · audio  │◀──────▶│  frames of changed state   │
 └──────────────────────────────────────────────┘ protocol└────────────────────────────┘
```

The engine never touches the DOM, so the same code runs in the worker, in unit tests
(synchronously, no worker) and headless.

## Source layout

| Path                                       | What lives there                                                                                             |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `src/engine/types.ts`                      | The board format: parts, wires, notes, custom chips, ports, diagnostics                                      |
| `src/engine/parts/defs.ts`                 | Every part's definition: size, ports, properties, power draw, docs                                           |
| `src/engine/board.ts`                      | Empty boards, ids, and `normalizeBoard` (untrusted JSON → valid board)                                       |
| `src/engine/builder.ts`                    | `BoardBuilder`: build boards in code (prebuilt computers, scenarios, tests)                                  |
| `src/engine/compiler.ts`                   | Board → `CompiledBoard`: nets, bus decode tables, power groups, diagnostics                                  |
| `src/engine/sim/`                          | The event queue and the 4-state logic simulator                                                              |
| `src/engine/bus.ts`                        | The transaction-level bus fabric (addresses, data, control, faults, packets)                                 |
| `src/engine/isa/microcode.ts`              | Control signals, the default SS-8 microcode, parsing and validation                                          |
| `src/engine/cpu/`                          | The ALU and the micro-stepped CPU                                                                            |
| `src/engine/asm/`                          | The assembler and disassembler                                                                               |
| `src/engine/devices/`                      | Memory, display, I/O devices, storage, timer, interrupts, cache                                              |
| `src/engine/logic/components.ts`           | Gates, flip-flops and building blocks                                                                        |
| `src/engine/runtime/`                      | The part runtime base class, clocks and power supplies                                                       |
| `src/engine/machine.ts`                    | `Machine`: builds the runtimes and runs, steps, rewinds and reports                                          |
| `src/engine/views.ts`                      | Plain-data views of each part, sent to the UI every frame                                                    |
| `src/ui/board/`                            | The board canvas: geometry, routing, camera, pixel-art sprites, renderer and the pointer/keyboard controller |
| `src/ui/state/`                            | The edited board (`doc`), undoable commands, edits, saving, share links                                      |
| `src/ui/sandbox/`                          | The sandbox screen: canvas, parts drawer, inspector, top bar, dialogs                                        |
| `src/ui/`                                  | Other screens: boot screen, start menu, settings                                                             |
| `src/boards/`, `src/programs/`             | Prebuilt boards and the example assembly programs they run                                                   |
| `src/styles/`, `src/assets/`, `src/audio/` | Palette, pixel font and icons, chiptune sound effects                                                        |

## From board to running machine

1. **Board.** A board is plain JSON: parts (type, position, properties), wires between
   `part:port` pairs, notes, and the custom chip designs it uses. Imports and share links
   go through `normalizeBoard`, which drops anything malformed and says what it dropped.
2. **Compile.** `compileBoard` flattens custom chips into ordinary parts (ids like
   `chip/part`), then merges connected pins into **nets** with union-find (junctions and
   chip pins are only wiring). Each net gets a kind (logic, address, data, control, power,
   clock) and a width; mixing kinds, mismatched widths, unwired inputs, two outputs on one
   wire, missing power or clock, overlapping addresses and dozens of other problems become
   **diagnostics** with a plain-language explanation and a suggested fix. It also builds
   each bus master's **decode table** (which device answers each address) and finds loops
   made only of gates.
3. **Machine.** `new Machine(compiled)` creates a runtime object for each part, registers
   logic components with the simulator and bus devices with the fabric, and powers up.
4. **Run.** The UI asks the machine to run for a slice of simulated time, then takes a
   **frame**: the views of parts that changed, net levels, bus packets, new diagnostics and
   sound events. Nothing else crosses the worker boundary.

The board is recompiled whenever its structure changes. Property edits that don't change
the structure (a clock's speed, a switch, a ROM's contents) are applied live.

## Time and logic

One tick is one nanosecond of simulated time. The logic simulator is **event-driven**: a
change on a wire schedules the parts that read it, and each part's output changes after
its delay (gates 2 ns, flip-flops 3 ns, larger blocks 4 ns). Values are **4-state**: 0, 1,
unknown (X) and floating (Z), bit by bit on buses up to 8 bits wide. Two outputs driving
different values on one wire is a short circuit (the wire becomes X and a diagnostic
fires).

A few rules keep this honest and fast:

- **Oscillation guard.** A wire that flips more than 160 times in 10 µs is frozen at X and
  reported. A NOT gate wired to itself really does oscillate; the guard stops it from
  eating the whole simulation.
- **Power-on nudge.** Wires start floating, so a loop made only of gates (a latch built
  from two NOR gates, a ring oscillator) would sit at "unknown" forever. Real circuits are
  tipped one way by electrical noise; 50 ns after start-up the engine nudges one wire in
  each such loop to 0. A latch then settles into a state and a ring oscillator starts
  oscillating. The nudge itself is never a clock edge for a flip-flop: an edge needs a
  known 0 followed by a 1.
- **Stuck-at faults** force bits of a wire to 0 or 1, whatever drives it.

## Buses

The CPU's address, data and control buses are modelled at the **transaction** level: a
read or write is one call that looks up the decode table, asks the devices that answer,
and records a packet for the animated wires. This is far faster than simulating every bus
line, and lets the engine explain bus problems precisely:

- nobody answers a read: the bus floats and reads `0xFF`;
- two devices answer: a **bus conflict**, and the CPU reads the AND of their bytes;
- a device answers but its data pin is on another wire (or none): the byte is lost;
- a write nobody receives, a push with no RAM under the stack, a device without power.

Slow devices add **wait states** that stretch the CPU's step. Faults can stick address or
data lines, which corrupts every transaction in a realistic way.

## The CPU

The SS-8 runs one **micro-step per rising clock edge** (see [ISA.md](ISA.md)). Within a
step, drivers put their values on the internal bus first (more than one is a conflict:
the bus reads their AND and a warning explains why), then latches copy it, then counters
and flags update. The microcode lives in the CPU's properties, so a board can carry its
own instruction set.

The CPU checks its clock against its rating (1 MHz). Overclocking, or running from a
power supply that is overloaded and sagging, makes bits flip at random with a probability
that grows with the abuse. The randomness comes from the machine's seeded generator.

## Power

Each power supply feeds the parts wired to its net. Every part draws a fixed load. Above
100% of capacity the voltage sags (a **brownout**: logic glitches); above 150% the supply
trips and everything on it loses power. Unpowered chips don't answer the bus, and RAM
forgets its contents. Logic gates need no power, to keep logic experiments simple.

## Determinism, rewind and hot swap

The engine never reads the real clock or `Math.random`: all randomness comes from a seeded
generator stored in the machine. The same board, seed and inputs always give the same run.

- **Rewind** takes `snapshot()`s of the whole machine (part states, every wire, the event
  queue, the random generator) and `restore()`s them into the same machine. A restored
  machine replays exactly the same future.
- **Hot swap** handles editing a running board: `carry()` saves the live state by part id
  and wire, the board is recompiled, and a new machine picks up where the old one was.
  RAM keeps its bytes, the CPU its registers, and time keeps going.

## The board editor

The board being edited is a plain object (`doc.board` in `src/ui/state/doc.svelte.ts`).
Every change is a **command** (`src/ui/state/commands.ts`) that can apply and revert
itself, touching only what it changes; `History` keeps the undo and redo stacks and merges
bursts (typing in a field, nudging with the arrow keys) into one step. After each command
`doc.version` goes up: that one number is what Svelte components and the canvas watch, so
big boards stay fast without deep reactive proxies. A short while after each change the
board is compiled again in the background of the main thread and its diagnostics appear.

Drawing is plain Canvas 2D (`src/ui/board/render.ts`). `BoardLayout` turns the board into
geometry (part rectangles, pin tips, wire routes) once per version. Parts are drawn from
pixel-art sprites painted once into off-screen canvases and cached (cleared when the theme
changes); live state such as LEDs and screens is drawn on top each frame. Below 7 px per
cell parts become simple blocks, and pin names appear from 16 px per cell. The canvas only
draws a frame when something asks for one.

All pointer, touch and keyboard handling lives in one small state machine
(`src/ui/board/controller.svelte.ts`): pressing, dragging, rubber-band selection, drawing
wires, placing parts, panning and pinching. While a drag is in progress the move is applied
to the board without going into the history, so wires follow; on release it is put back
and done once more as a real command.

Boards are autosaved to IndexedDB a second after each change. Share links pack the whole
board into the URL hash with lz-string; anything coming from a link, a file or storage goes
through `normalizeBoard` before it is used.

## Diagnostics

Every problem the compiler or the running machine finds is a `Diagnostic`: a code, a
severity, the parts involved, a title, an explanation and usually a fix. Run-time
diagnostics are counted rather than repeated, and their text is only built when shown, so
a fault that fires a million times a second costs almost nothing.

## Testing

- **Unit tests** (Vitest) drive the engine directly: the assembler, microcode, every CPU
  instruction through real programs, logic parts, the compiler and the machine
  (determinism, rewind, hot swap, power failures, bus faults, storage, caches). The editor's
  pure parts are tested too: commands and undo, geometry and routing, wire branching, copy
  and paste, share links and the prebuilt computer.
- **End-to-end tests** (Playwright) click through the app in a real browser.
- `npm run lint`, `npm run check` (svelte-check and `tsc`) and `npm run build` run in CI on
  every push.
