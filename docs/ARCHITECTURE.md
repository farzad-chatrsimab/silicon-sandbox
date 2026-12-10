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
| `src/engine/session/`                      | The runner that drives a machine in real time, its Web Worker and the typed protocol between them            |
| `src/engine/debug/`                        | The debugger's expression language (watches and conditional breakpoints)                                     |
| `src/engine/views.ts`                      | Plain-data views of each part, sent to the UI every frame                                                    |
| `src/ui/board/`                            | The board canvas: geometry, routing, camera, pixel-art sprites, renderer and the pointer/keyboard controller |
| `src/ui/state/`                            | The edited board (`doc`), undoable commands, edits, custom chips, My chips, zoom levels, saving, sharing     |
| `src/ui/sandbox/`                          | The sandbox screen: canvas, parts drawer, inspector, top bar, tool dock, Microcode Lab, close-ups            |
| `src/ui/code/`                             | The CodeMirror assembly mode and `AsmEditor`, the facade the code panel loads on first use                   |
| `src/content/`                             | Field Guide entries and their text format, scenarios, challenges and their checkers, discoveries             |
| `src/ui/guide/`, `src/ui/challenges/`      | The Field Guide browser and the Challenges page (with the discoveries collection)                            |
| `src/ui/narrate/`, `src/ui/discover/`      | "What's happening?" narration and discovery spotting: pure TypeScript fed by the frames                      |
| `src/ui/`                                  | Other screens: boot screen, start menu, settings                                                             |
| `src/boards/`, `src/programs/`             | Prebuilt boards and the example assembly programs they run                                                   |
| `src/styles/`, `src/assets/`, `src/audio/` | Palette, pixel font and icons, chiptune sound effects and the Sound Chip player                              |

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

## Running in real time

The UI never calls the machine directly. `src/engine/session/runner.ts` owns it and takes
**commands** (run, pause, step, step back, seek, reset, power cycle, speed, a switch
flipped, a key typed…) defined in `protocol.ts`; it answers with **events**: frames,
stops at breakpoints, halts, disk writes and errors. Everything that crosses is plain data.

- **Hosts.** `worker.ts` runs the runner in a module Web Worker, so a busy machine never
  makes the page stutter; its timer only ticks while the machine runs. `SyncHost` runs the
  same runner on the calling thread, for tests and for browsers without module workers.
- **Real time.** Every 16 ms the host says how much real time passed; the runner advances
  simulated time by that much times the speed (0.01× to 10×, or as fast as possible),
  checking the clock every 20,000 events so no tick takes longer than about 12 ms. It
  measures how fast it really went, so the run bar can say when a machine can't keep up.
- **Frames** go out at most every 33 ms while running, and after every command. They hold
  only the parts whose state changed, so a quiet board costs almost nothing.
- **Rewind.** The runner snapshots the machine every 250 ms of real time while running and
  after every step (up to 240 snapshots, about a minute). The timeline slider and Step
  back restore them; carrying on from the past forgets the old future.
- **Following the editor.** `src/ui/state/sim.svelte.ts` sends the board to the runner
  each time it is recompiled. If only positions or properties changed, the runner applies
  the properties to the live machine; if the wiring changed, it hot-swaps (see below).
  Opening another board starts a fresh, paused machine.
- **Bus packets.** The bus fabric records each address, control strobe and data byte with
  the part that sent it and the part that received it. The canvas finds the path between
  them along the bus wires (`src/ui/board/packets.ts`) and animates a few of the newest
  ones as small squares carrying their value.
- **Captions.** After a single step, `src/engine/cpu/caption.ts` turns the CPU's last
  micro-step (its control signals and the values that moved) into a sentence such as
  "Memory at 0x02 sends the instruction byte 0x12 over the data bus into IR."

Using the machine is not editing it: flipping a switch or toggle while it runs is saved
with the board but is not an undo step, and push buttons, manual clocks and the keyboard
only reach the running machine.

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

## Zoom levels and custom chips

A custom chip's design (`ChipDef`) lives once in `board.chips`; every chip on the board is
a part of type `chip` pointing at it. The compiler flattens chips away: a part `p2` inside
chip `p5` becomes `p5/p2`, each pin links the outside port `p5:A` to the inside `pin` part,
and from then on the simulator only sees gates and wires. Nothing in the engine knows a
chip was ever there, which is why chips cost nothing at run time and behave exactly like
their insides.

Going inside a chip is a **scope** in `doc` (`src/ui/state/doc.svelte.ts`). `doc.scope` is
the path of chips we are in; `doc.target` is the design's insides dressed up as a board,
sharing the design's own arrays, so every editing tool, command and the canvas work there
unchanged while `doc.board` stays the whole board that runs, saves and shares. Each level
has its own undo history. Leaving a chip turns its Chip pin parts into the design's pins
(`syncPins`), removes wires above that went to pins that are gone, and records the whole
visit as one `SetChipDef` step on the level above. Live values inside come from the copy
of the chip we went in through: `doc.flatId('p2')` is `p5/p2`, and the canvas maps views
and wire levels through that prefix.

`src/ui/state/chips.ts` holds the pure chip operations: planning pins from the wires that
cross the edge of a selection, packaging (one undoable command), unpacking, restyling a
design, and finding the designs a design needs. `src/ui/state/library.svelte.ts` is
**My chips**, saved in IndexedDB beside the boards, always with every nested design.

`src/ui/state/zoom.svelte.ts` stacks close-ups (**lenses**) on top of the chip scopes: the
CPU's datapath (`CpuInside.svelte`, lit by the signals of its last micro-step), the ALU as
gates (`AluInside.svelte`, traced bit by bit by `aluGates.ts`, which tests check against
the engine's `alu()` for every operation), and memory as a grid (`MemoryInside.svelte`).
They read the same live views as everything else, so they work while running, stepping
and rewinding. The slowest speed and the `change` step (go to the next event in the queue)
make the event-driven logic simulator's gate delays visible.

## Debugging, tracing and faults

The tools in the dock ([user guide](TOOLS.md)) are built into the engine rather than
bolted onto the UI, so they see exactly what the simulation does and cost nothing when
they're off.

- **Breakpoints.** Address breakpoints are a 256-byte table in the CPU, checked at every
  instruction boundary. Write watchpoints are a second table, checked when the CPU writes
  to memory. Instruction and condition breakpoints install an `onBoundary` hook on the CPU
  only while there are some. Conditions are compiled once (`debug/expr.ts`) into closures
  and fire when they _turn_ true. The machine carries every CPU's debug settings across a
  hot swap.
- **Watches and probes** read values without side effects: `Machine.peekAddr` asks the
  memory chips directly instead of driving a bus cycle, and probes read a net's current
  value (logic nets bit by bit, buses as their last value, with floating and unknown bits).
- **Logic analyzer.** `Machine.setTrace` marks the chosen nets in the logic simulator and
  the bus fabric. Every change of a marked net appends five numbers (channel, time, value,
  unknown bits, floating bits) to a buffer that each frame takes as a `Float64Array`
  transfer. The buffer is capped: when the UI can't keep up, the machine records a gap and
  restarts every channel from its current value, so the display shows a hatched gap
  instead of wrong waveforms.
- **Faults.** A stuck bit is a pair of masks per net (`stuck0`, `stuck1`) applied wherever
  the logic simulator or the bus resolves a value, so a stuck data bit corrupts every
  transfer exactly as a short circuit would. Stuck faults persist across edits and hot
  swaps until repaired. Bit flips change a register or a memory byte once and aren't
  stored; a cosmic ray also leaves a diagnostic saying what it hit.
- **Microcode.** A CPU's `microcode` property holds the serialised instruction set (empty
  means the default). The CPU compiles it into per-opcode step tables when the machine is
  built, and the code editor assembles with the same instruction set, so instructions
  invented in the Lab work everywhere at once.

## Diagnostics

Every problem the compiler or the running machine finds is a `Diagnostic`: a code, a
severity, the parts involved, a title, an explanation and usually a fix. Run-time
diagnostics are counted rather than repeated, and their text is only built when shown, so
a fault that fires a million times a second costs almost nothing.

## Sound, loading and access

- **Sound.** `src/audio/sfx.ts` synthesises every effect with oscillators and 1-bit noise; nothing is
  recorded. The Sound Chip's writes travel to the UI as `SoundEvent`s in each frame, timestamped in
  simulated time; `src/audio/chip.ts` plays them through the same `AudioContext`, one voice per chip,
  spread over the frame at the current speed so a melody keeps its rhythm. `soundWatch.svelte.ts` adds
  the machine's other noises: a crackle when a short circuit appears, the power dying when a supply
  trips, and a tick per edge for clocks at 8 Hz or slower.
- **Loading.** Only the start menu is in the first download. `App.svelte` imports every other page
  with `import()` on first visit, so the engine, the board and the guide arrive with the sandbox, and
  the code panel loads CodeMirror (the largest library) only when an editor is first shown.
- **Keyboard.** `[` and `]` visit parts, Enter moves into the Inspector, and each pin there has a
  button that starts a wire and, on another part, finishes it: the same `connect` edit a mouse drag
  makes. The first pin stays marked on the board while you pick the second.
- **Small screens.** Under 560 px wide the sandbox opens with a "best on a bigger screen" note
  (once a visit); looking around anyway closes the tool dock so the board gets the screen, and the
  bars scroll sideways. Tablets get the full sandbox with touch panning and pinch zoom.

## Testing

- **Unit tests** (Vitest) drive the engine directly: the assembler, microcode, every CPU
  instruction through real programs, logic parts, the compiler and the machine
  (determinism, rewind, hot swap, power failures, bus faults, storage, caches). The editor's
  pure parts are tested too: commands and undo, geometry and routing, wire branching, copy
  and paste, share links and the prebuilt computer. Custom chips are tested end to end:
  packaged circuits keep their truth tables through share links, undo, unpacking, nesting,
  restyling and editing inside a scope, and My chips round-trips through storage. The runner is tested through
  `SyncHost` with a fake clock: real-time pacing, speeds, stepping (down to single gate
  delays), rewind, live property changes, register edits and hot swap. Bus packets are tested from real traffic to the paths they take.
  Phase 6 adds the debugger (breakpoints of every kind, watch expressions, the trace
  buffer and its gaps, stuck and flipped bits) and every example program run on the
  prebuilt computer, plus a Microcode Lab round trip: an invented instruction assembles
  and runs, and a broken one fails the way it should.
  Phase 7 adds the learning layers: every Field Guide link and Try it setup, every scenario
  board, each challenge solved (and failed in the ways people fail it, with the right
  message), the narrator's sentences for real running machines, and discovery spotting
  from real frames and board edits.
  Phase 8 checks that every palette keeps text, coloured messages and button labels at
  WCAG AA contrast.
- **End-to-end tests** (Playwright) click through the app in a real browser: boot, settings,
  the tools (assemble and load an example, stop at a breakpoint, record the CPU buses,
  stick and repair a wire, open the Microcode Lab), the learning layers (a Field Guide
  Try it, a challenge check, narration, a discovery) and access: wiring two parts with
  the keyboard alone, the phone notice, a name on every button and link, and Continue
  on the start menu.
- `npm run lint`, `npm run check` (svelte-check and `tsc`) and `npm run build` run in CI on
  every push.
