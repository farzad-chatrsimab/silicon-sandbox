/** Field Guide: the sandbox's own tools, for building, watching and breaking. */
import { computerTry, instructionTry, setup } from './setups';
import type { GuideEntry } from './types';

const COUNTER = `; Count on the LEDs and the display.
COUNT   = 0x80
        LDI 0
        STA COUNT
loop:   LDA COUNT
        OUT 2
        OUT 3
        ADD #1
        STA COUNT
        JMP loop
`;

export const TOOL_ENTRIES: GuideEntry[] = [
  {
    id: 'building',
    title: 'Building on the board',
    category: 'tools',
    summary: 'Placing parts, drawing wires, selecting, moving, copying and undoing.',
    keywords: [
      'place',
      'wire',
      'select',
      'move',
      'delete',
      'copy',
      'paste',
      'undo',
      'notes',
      'keyboard shortcuts',
      'pan',
      'zoom',
    ],
    body: `- **Place a part**: drag it from the parts drawer on the left, or click it and then click the board. Hold Shift to place several.
- **Draw a wire**: click a pin, click the board to add bends, then click another pin (or a wire, which adds a junction). Esc cancels.
- **Select**: click a part or wire, or drag a box around several. Shift adds to the selection.
- **Move**: drag the selection. Arrow keys nudge it.
- **Copy, paste, duplicate**: Ctrl+C, Ctrl+V, Ctrl+D. **Delete** removes the selection.
- **Undo and redo**: Ctrl+Z and Ctrl+Y. Every change can be undone.
- **Notes**: press N for a sticky note. Double-click it to write.
- **Look around**: drag the empty board (or hold Space) to pan, scroll to zoom, F to fit everything in view.

The **Inspector** on the right shows whatever is selected: its settings, its live state, and a short explanation with a link to its Field Guide page.`,
    related: ['wires', 'custom-chips', 'stepping'],
    tryIt: setup(
      'a switch and a lamp, not yet wired',
      'Wire them: click the switch’s pin on its right, then click the lamp’s pin on its left. Then click the switch.',
      (b) => {
        b.part('toggle', 0, 0, {}, 'Switch');
        b.part('lamp', 9, 0, { color: 9 }, 'Lamp');
        return { x: 0, y: 4, w: 22 };
      },
    ),
  },
  {
    id: 'code-editor',
    title: 'Code editor',
    category: 'tools',
    summary: 'Write assembly for a ROM or RAM chip, with plain-language errors (E).',
    keywords: ['editor', 'code', 'program', 'assemble', 'load into rom', 'examples', 'source'],
    body: `Press **E** (or the Code tab under the board) to write [[assembly]] for a ROM or RAM chip.

- **Program for** picks the chip. Each chip keeps its own program.
- **Examples** loads one of the ready-made programs: hello world, an LED counter, a tiny game and more.
- The gutter shows each line's address and its machine-code bytes. Mistakes are explained under the line, with a guess at what you meant.
- **Load into ROM** writes the bytes into the chip, as one undoable edit. For RAM the button is **Write to RAM**.
- Click the gutter beside a line to set a breakpoint there (see [[debugger]]).

While the machine runs, the line the CPU is on lights up.`,
    related: ['assembly', 'debugger', 'rom'],
    tryIt: instructionTry(
      'Select the ROM and press E. Change ADD #1 to ADD #2, press Load into ROM, then Run: it counts in twos.',
      `        LDI 0
loop:   OUT 3
        ADD #1
        JMP loop
`,
    ),
  },
  {
    id: 'stepping',
    title: 'Running and stepping',
    category: 'tools',
    summary: 'Run, pause, step by instruction, by clock tick or by gate, and go back in time.',
    keywords: [
      'run',
      'pause',
      'step',
      'micro-step',
      'gate step',
      'step back',
      'rewind',
      'speed',
      'slow-mo',
      'reset',
      'power cycle',
    ],
    body: `The run bar above the board controls time:

- **Run / Pause** (R): run the machine in real time.
- **Step** (S): one whole instruction, then pause.
- **Micro-step** (M): one clock tick, one [[microcode]] step.
- **Gate step** (G): to the very next moment any signal changes, such as one gate switching.
- **Step back** (B): undo time, one step at a time. The timeline slider rewinds through the last minute.
- **Reset**: the CPU starts its program again, but memory keeps what it holds. **Power cycle**: everything off and on, and RAM forgets.
- **Speed**: from Slow-mo (watch gates switch one by one) to Max.`,
    related: ['debugger', 'timing', 'fetch-execute'],
    tryIt: instructionTry(
      'Try each way of moving time: S steps one instruction, M one clock tick, G one signal change, and B goes back. Press R to let it run.',
      COUNTER,
      2,
    ),
  },
  {
    id: 'debugger',
    title: 'Debugger',
    category: 'tools',
    summary: 'Registers, watches and breakpoints: stop the machine exactly where you want.',
    keywords: ['debug', 'breakpoint', 'watch', 'watchpoint', 'registers', 'condition', 'bug'],
    body: `The **Debug** tab under the board shows the CPU's registers and flags, and the next instruction it will run.

**Watches** are expressions worked out live: \`a\`, \`pc\`, \`z\`, \`[0x80]\` (the byte at 0x80), \`[count]\` (a variable of your program), \`a * 2\`, \`a == 5 && c\`.

**Breakpoints** pause the machine:
- **at an address**, before that instruction runs (or click the code editor's gutter);
- **on a write** to a memory address;
- **on an instruction**, such as every \`OUT\`;
- **on a condition**, such as \`[count] == 10\`.

When the machine stops, a notice above the board says why.`,
    related: ['stepping', 'code-editor', 'probe'],
    tryIt: instructionTry(
      'Open the Debug tab. Add a watch for [0x80], then add a breakpoint on the condition [0x80] == 5 and press Run: the machine stops at 5.',
      COUNTER,
      10,
    ),
  },
  {
    id: 'probe',
    title: 'Probe',
    category: 'tools',
    summary: 'Pin a live readout to any wire (P).',
    keywords: ['probe', 'multimeter', 'measure', 'readout', 'wire value'],
    body: `Pick the **probe** in the top bar (or press **P**) and click any wire or pin: a small flag pins a live readout to that spot. It shows \`1\` or \`0\`, a bus value like \`3A\`, \`Z\` when nothing drives the wire, or \`?\` when two parts fight over it.

Click more wires to add more probes. Esc puts the probe down. The Debug tab lists every probe, with a button to record it in the [[logic-analyzer]].`,
    related: ['logic-analyzer', 'signals', 'debugger'],
    tryIt: computerTry(
      'a slow computer to probe',
      'Press P, then click the data bus wire (the one from the CPU’s D pin): the flag shows each byte as it passes. Click the clock wire too. Esc puts the probe away.',
      {
        hz: 4,
        program: `        LDI 0
loop:   OUT 2
        ADD #1
        JMP loop
`,
        row1: [{ type: 'rom' }, { type: 'leds', label: 'LEDs' }],
      },
    ),
  },
  {
    id: 'logic-analyzer',
    title: 'Logic analyzer',
    category: 'tools',
    summary: 'Record wires over time and see their history as waveforms (L).',
    keywords: ['logic analyzer', 'waveform', 'oscilloscope', 'timing diagram', 'record', 'signals'],
    body: `The **logic analyzer** (press **L**) records chosen wires over time and draws them as waves, like the instrument on an engineer's bench.

- **CPU buses** adds the clock, the address and data buses and the control lines in one go. Or pick any signal, or select a wire and press **Record** in the Inspector.
- Single wires draw as high and low lines; buses as boxes with their value inside.
- Scroll to zoom and drag to pan. Click to drop a cursor and read every signal at that moment.`,
    related: ['probe', 'buses', 'timing'],
    tryIt: instructionTry(
      'Press L to open the analyzer, click CPU buses, then Run for a moment and Pause. Zoom in on one instruction: the address goes out, the data comes back.',
      `        LDI 0
loop:   OUT 2
        ADD #1
        JMP loop
`,
      100,
    ),
  },
  {
    id: 'problems',
    title: 'Problems',
    category: 'tools',
    summary: 'A list of everything wrong with the board, explained, worst first.',
    keywords: ['problems', 'errors', 'warnings', 'diagnostics', 'fix', 'help', 'broken'],
    body: `The **Problems** tab lists everything the simulator finds wrong, worst first: a missing clock, an unpowered chip, two chips answering the same address, an overloaded power supply, a wire with two drivers, a program reading from empty space. Each one says what is wrong and how to fix it. Click one to light up the parts involved.

The top bar shows the count at a glance. The same tab holds the chaos tools for breaking things on purpose (see [[faults]]).`,
    related: ['faults', 'short-circuits', 'debugger'],
    tryIt: computerTry(
      'a computer with something missing',
      'This computer’s clock isn’t wired to the CPU. Open the Problems tab to read what’s wrong, click the problem to find the parts, then wire the clock’s CLK pin to the CPU.',
      {
        hz: 100,
        unwiredClock: true,
        program: `        LDI 0
loop:   OUT 2
        ADD #1
        JMP loop
`,
        row1: [{ type: 'rom' }, { type: 'leds', label: 'LEDs' }],
      },
    ),
  },
  {
    id: 'faults',
    title: 'Breaking things on purpose',
    category: 'tools',
    summary: 'Cut wires, flip bits, jam signals and overclock, to see how computers fail.',
    keywords: [
      'chaos',
      'break',
      'fault',
      'cut',
      'scissors',
      'stuck',
      'cosmic ray',
      'overclock',
      'flip a bit',
    ],
    body: `You learn a lot about a machine by breaking it. The sandbox has tools for that:

- **Scissors** (K): click a wire to cut it, even while the machine runs. Undo joins it again.
- **Cosmic ray**: flips one random bit in RAM or a CPU register (see [[bit-flips]]).
- **Flip a bit**: flips the exact bit you choose.
- **Stick a wire**: jams one bit of a wire at 0 or 1, until you press Repair.
- **Overclock**: runs the clock at 4 MHz, far too fast (see [[overclocking]]).
- And you can delete a part while the machine runs: pull out the RAM and see what the program reads.

The chaos tools are in the Problems tab, and a selected wire can be broken from the Inspector.`,
    related: ['bit-flips', 'overclocking', 'problems', 'short-circuits'],
    tryIt: instructionTry(
      'Press Run. Then break it: open the Problems tab and stick a bit of the data bus at 1, or press K and cut the wire into the RAM. Repair all puts it right.',
      COUNTER,
      10,
    ),
  },
  {
    id: 'microcode-lab',
    title: 'Microcode Lab',
    category: 'tools',
    summary: 'Rewrite how the CPU’s instructions work, or invent new ones.',
    keywords: ['microcode', 'lab', 'new instruction', 'custom instruction', 'control signals', 'isa'],
    body: `Select the CPU and press **Microcode Lab** in the Inspector to see the [[microcode]] of every instruction: one step per clock tick, each a set of control signals.

- Toggle signals on a step, pick the ALU's operation, or add a condition (run this step only if a flag is set). Or type steps as text: \`PCO MARI | MEMO II PC+\`.
- **New instruction** takes a free opcode: give it a syntax like \`INC\` and steps like \`ALU=INC ALUO AI FU END\`. After **Apply**, the code editor accepts it at once.
- **Checks** explains mistakes as you go: two registers driving the bus at once, a latch with nothing to latch.
- **Reset to default** brings back the standard instruction set.

The microcode is saved inside the CPU part, so it travels with the board and its share links.`,
    related: ['microcode', 'fetch-execute', 'cpu'],
    tryIt: instructionTry(
      'Select the CPU, open the Microcode Lab and add a new instruction: syntax INC, steps ALU=INC ALUO AI FU END. Apply it, then put INC in the program instead of ADD #1.',
      `        LDI 0
loop:   OUT 3
        ADD #1
        JMP loop
`,
    ),
  },
  {
    id: 'sharing',
    title: 'Saving and sharing',
    category: 'tools',
    summary: 'Your board saves itself; Boards keeps copies; Share makes a link.',
    keywords: ['save', 'load', 'share', 'link', 'export', 'import', 'autosave', 'boards', 'file'],
    body: `- Your board is **saved automatically** in this browser after every change. Come back tomorrow and it's still there.
- **Boards** in the top bar keeps named copies: save one, start a new board, open an old one.
- **Share** makes a link with the whole board packed inside it. Anyone who opens the link gets their own copy to play with. Nothing is uploaded anywhere.
- Boards can also be exported to a file and imported again.

Everything stays in your browser: there are no accounts and no server.`,
    related: ['building', 'custom-chips'],
  },
];
