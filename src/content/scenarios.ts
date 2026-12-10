/**
 * Starter scenarios: prebuilt boards to load, poke at and remix. There's no order and
 * nothing to finish: each one is a good place to start breaking things.
 *
 * Every scenario is built in code (so it always matches the current part set) and comes
 * with a note on the board saying what it is and what to try.
 */
import { addComputer, computerBoard, romProps } from '../boards/computer';
import { noteHeight } from '../boards/layout';
import { BoardBuilder, type Board, type ChipDef } from '../engine';
import catchGame from '../programs/catch.asm?raw';
import hello from '../programs/hello.asm?raw';
import ledCounter from '../programs/led-counter.asm?raw';

export type ScenarioTag = 'computer' | 'logic' | 'broken' | 'memory' | 'io' | 'chips';

export interface Scenario {
  id: string;
  title: string;
  summary: string;
  tags: ScenarioTag[];
  /** Ideas for things to try, shown in the gallery and on the board. */
  tryThese: string[];
  build(): Board;
}

/** The note every scenario board carries: a title line, then the ideas. */
function introNote(
  b: BoardBuilder,
  s: Pick<Scenario, 'title' | 'summary' | 'tryThese'>,
  x: number,
  y: number,
  w = 28,
): void {
  const text = `${s.title.toUpperCase()}\n${s.summary}\n\nTry this:\n${s.tryThese.map((t) => `• ${t}`).join('\n')}`;
  b.note(x, y, w, noteHeight(text, w), text, 9);
}

// ------------------------------------------------------------------ programs

const MEMORY_TEST = `; MEMORY TEST
; Writes a pattern into every RAM address from 0x80 to 0xEF (each byte
; holds its own address), reads it all back, and prints the verdict on the
; terminal. A failing address is shown on the 7-segment display.

TERM    = 4
SEG     = 3
START   = 0x80
END     = 0xF0

        LDB #START
fill:   LDA B               ; the pattern: the address itself
        STA [B]
        ADD #1
        LDB A
        CMP #END
        JNZ fill

        LDB #START
check:  LDA [B]             ; read it back...
        CMP B               ; ...is it still the address?
        JNZ bad
        LDA B
        ADD #1
        LDB A
        CMP #END
        JNZ check
        LDB #okmsg
        JMP print

bad:    LDA B
        OUT SEG             ; where it went wrong
        LDB #badmsg

print:  LDA [B]
        CMP #0
        JZ  done
        OUT TERM
        LDA B
        ADD #1
        LDB A
        JMP print
done:   HLT

okmsg:  .string "RAM OK!"
badmsg: .string "RAM BAD AT (7SEG)"
`;

const IT_WORKS = `; IT WORKS!
; Prints a message one character at a time with a subroutine. CALL and
; RET keep the way back on the stack, so they need working RAM there.

TERM    = 4

        LDB #msg
next:   LDA [B]
        CMP #0              ; a 0 byte ends the message
        JZ  done
        CALL putc
        LDA B
        ADD #1
        LDB A
        JMP next
done:   HLT

putc:   OUT TERM            ; print the character in A
        RET

msg:    .string "IT WORKS!"
`;

const TIMER_TICK = `; TIMER TICK
; The main loop counts on the LEDs as fast as it can. Every time the timer
; runs out it interrupts the CPU: the handler adds one to the 7-segment
; display, then RET goes back to exactly where the main loop was.

LEDS    = 2
SEG     = 3
T_RELOAD = 0xF5
T_CTRL  = 0xF6
PIC_MASK = 0xF8
PIC_VEC = 0xF9
PIC_EOI = 0xFA
TICKS   = 0x80

        JMP start
vectors: JMP tick           ; input 0 of the interrupt controller lands here

start:  LDI 0
        STA TICKS
        LDI vectors
        STA PIC_VEC         ; where the handlers are
        LDI 1
        STA PIC_MASK        ; let input 0 (the timer) interrupt
        LDI 250
        STA T_RELOAD        ; 1000 Hz / 250 = 4 ticks a second
        LDI 3
        STA T_CTRL          ; count, and interrupt when done

        LDI 0
main:   OUT LEDS            ; the main program: just count
        ADD #1
        JMP main

tick:   PUSH A              ; save what the main loop was using
        PUSH F
        LDA TICKS
        ADD #1
        STA TICKS
        OUT SEG
        LDI 3
        STA T_CTRL          ; tell the timer we noticed
        STA PIC_EOI         ; end of interrupt
        POP F
        POP A
        RET
`;

const BOOT_COUNTER = `; BOOT COUNTER
; Reads a count from block 0 of the disk, adds one, writes it back and shows
; it. The disk keeps its contents when the power goes off: RAM would not.

SEG     = 3
TERM    = 4
BLOCK   = 0x08
OFFSET  = 0x09
DATA    = 0x0A
STATUS  = 0x0B

        LDI 0
        OUT BLOCK           ; seek to block 0
wait:   IN  STATUS          ; the disk needs time to get there
        AND #0x80
        JNZ wait
        LDI 0
        OUT OFFSET
        IN  DATA            ; the count so far
        ADD #1
        LDB A
        LDI 0
        OUT OFFSET          ; back to the same byte
        LDA B
        OUT DATA            ; store the new count
        OUT SEG
        LDB #msg
print:  LDA [B]
        CMP #0
        JZ  done
        OUT TERM
        LDA B
        ADD #1
        LDB A
        JMP print
done:   HLT
msg:    .string "BOOTED AGAIN!\\n"
`;

const COUNT_DOWN = `; COUNT DOWN on the LEDs
        LDI 255
loop:   OUT 2
        SUB #1
        JMP loop
`;

// ------------------------------------------------------------------ custom chips

const PLUS = ['........', '...ff...', '...ff...', '.ffffff.', '.ffffff.', '...ff...', '...ff...', '........'];
const PLUS3 = [
  '........',
  '..f.....',
  '.fff.99.',
  '..f..99.',
  '......9.',
  '.99..99.',
  '.99.....',
  '........',
];

const HALF_ADDER: ChipDef = {
  id: 'half-adder',
  name: 'Half adder',
  description: 'Adds two bits: S = A XOR B, C = A AND B.',
  color: 13,
  icon: PLUS,
  w: 4,
  h: 4,
  pins: [
    { id: 'A', label: 'A', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 1, inner: 'pa' },
    { id: 'B', label: 'B', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 3, inner: 'pb' },
    { id: 'S', label: 'S', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 1, inner: 'ps' },
    { id: 'C', label: 'C', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 3, inner: 'pc' },
  ],
  parts: [
    { id: 'pa', type: 'pin', x: 0, y: 0, props: { dir: 'in', label: 'A' } },
    { id: 'pb', type: 'pin', x: 0, y: 6, props: { dir: 'in', label: 'B' } },
    { id: 'x', type: 'xor', x: 6, y: 0, props: {} },
    { id: 'n', type: 'and', x: 6, y: 6, props: {} },
    { id: 'ps', type: 'pin', x: 13, y: 1, props: { dir: 'out', label: 'S' } },
    { id: 'pc', type: 'pin', x: 13, y: 7, props: { dir: 'out', label: 'C' } },
  ],
  wires: [
    { id: 'w1', a: { part: 'pa', port: 'P' }, b: { part: 'x', port: 'A' } },
    { id: 'w2', a: { part: 'pb', port: 'P' }, b: { part: 'x', port: 'B' } },
    { id: 'w3', a: { part: 'pa', port: 'P' }, b: { part: 'n', port: 'A' } },
    { id: 'w4', a: { part: 'pb', port: 'P' }, b: { part: 'n', port: 'B' } },
    { id: 'w5', a: { part: 'x', port: 'Y' }, b: { part: 'ps', port: 'P' } },
    { id: 'w6', a: { part: 'n', port: 'Y' }, b: { part: 'pc', port: 'P' } },
  ],
};

const FULL_ADDER: ChipDef = {
  id: 'full-adder',
  name: 'Full adder',
  description: 'Adds three bits (A, B and a carry in) with two half adders and an OR gate.',
  color: 14,
  icon: PLUS3,
  w: 4,
  h: 6,
  pins: [
    { id: 'A', label: 'A', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 1, inner: 'pa' },
    { id: 'B', label: 'B', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 3, inner: 'pb' },
    { id: 'CI', label: 'CI', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 5, inner: 'pci' },
    { id: 'S', label: 'S', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 1, inner: 'ps' },
    { id: 'CO', label: 'CO', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 4, inner: 'pco' },
  ],
  parts: [
    { id: 'pa', type: 'pin', x: 0, y: 0, props: { dir: 'in', label: 'A' } },
    { id: 'pb', type: 'pin', x: 0, y: 4, props: { dir: 'in', label: 'B' } },
    { id: 'pci', type: 'pin', x: 0, y: 10, props: { dir: 'in', label: 'CI' } },
    { id: 'h1', type: 'chip', x: 6, y: 0, props: { def: 'half-adder' } },
    { id: 'h2', type: 'chip', x: 14, y: 5, props: { def: 'half-adder' } },
    { id: 'or', type: 'or', x: 22, y: 9, props: {} },
    { id: 'ps', type: 'pin', x: 28, y: 5, props: { dir: 'out', label: 'S' } },
    { id: 'pco', type: 'pin', x: 28, y: 10, props: { dir: 'out', label: 'CO' } },
  ],
  wires: [
    { id: 'w1', a: { part: 'pa', port: 'P' }, b: { part: 'h1', port: 'A' } },
    { id: 'w2', a: { part: 'pb', port: 'P' }, b: { part: 'h1', port: 'B' } },
    { id: 'w3', a: { part: 'h1', port: 'S' }, b: { part: 'h2', port: 'A' } },
    { id: 'w4', a: { part: 'pci', port: 'P' }, b: { part: 'h2', port: 'B' } },
    { id: 'w5', a: { part: 'h2', port: 'S' }, b: { part: 'ps', port: 'P' } },
    { id: 'w6', a: { part: 'h1', port: 'C' }, b: { part: 'or', port: 'A' } },
    { id: 'w7', a: { part: 'h2', port: 'C' }, b: { part: 'or', port: 'B' } },
    { id: 'w8', a: { part: 'or', port: 'Y' }, b: { part: 'pco', port: 'P' } },
  ],
};

// ------------------------------------------------------------------ the scenarios

const minimal: Scenario = {
  id: 'minimal',
  title: 'Minimal computer',
  summary:
    'The smallest computer that does something: power, a clock, a CPU, a ROM with a program, and LEDs.',
  tags: ['computer'],
  tryThese: [
    'Press Run and watch the LEDs count in binary.',
    'Set the clock to Manual and step one instruction at a time (S).',
    'Delete the clock wire while it runs. The CPU freezes mid-step.',
    'Press E and change the wait loop to count faster.',
  ],
  build() {
    return computerBoard(
      'Minimal computer',
      {
        hz: 1000,
        psu: { capacity: 20 },
        program: ledCounter,
        row1: [{ type: 'rom' }, { type: 'leds', label: 'LEDs' }],
      },
      (b) => introNote(b, minimal, 2, 28, 30),
    );
  },
};

const twoRam: Scenario = {
  id: 'two-ram',
  title: 'Two RAM chips',
  summary: 'RAM is split across two chips at different addresses. A memory test checks every byte.',
  tags: ['computer', 'memory'],
  tryThese: [
    'Run it: the terminal says RAM OK!',
    'Delete RAM high and run again. Which address fails?',
    'Move RAM high to base 0xA0 so the chips overlap, and read the Problems tab.',
    'Shrink RAM low to 16 bytes and find the gap with the memory test.',
  ],
  build() {
    return computerBoard(
      'Two RAM chips',
      {
        hz: 10_000,
        program: MEMORY_TEST,
        row1: [
          { type: 'rom' },
          { type: 'ram', label: 'RAM low', props: { base: 0x80, size: 0x30 } },
          { type: 'ram', label: 'RAM high', props: { base: 0xb0, size: 0x40 } },
          { type: 'sevenseg', label: '7-segment' },
        ],
        row2: [{ type: 'terminal', label: 'Terminal' }],
      },
      (b) => introNote(b, twoRam, 2, 30, 24),
    );
  },
};

const broken: Scenario = {
  id: 'broken',
  title: 'Broken computer: can you fix it?',
  summary: 'This computer should print IT WORKS! on its terminal, but four things are wrong with it.',
  tags: ['computer', 'broken'],
  tryThese: [
    'Press Run. Nothing happens: why? The Problems tab has clues.',
    'Click every part and read its settings in the Inspector.',
    'Probe the wires (P) to see which ones carry nothing.',
    'Open it from Challenges to have your repair checked.',
  ],
  build: brokenComputer,
};

/** Also the starting board of the "Repair shop" challenge. */
export function brokenComputer(): Board {
  return computerBoard(
    'Broken computer',
    {
      hz: 10_000,
      unwiredClock: true,
      psu: { capacity: 12 },
      program: IT_WORKS,
      row1: [{ type: 'rom' }, { type: 'ram', props: { base: 0x40 } }, { type: 'leds', label: 'LEDs' }],
      row2: [
        { type: 'terminal', label: 'Terminal', props: { base: 7 } },
        { type: 'display', label: 'Screen' },
        { type: 'storage', label: 'Disk' },
      ],
    },
    (b) => introNote(b, broken, 2, 30, 24),
  );
}

const game: Scenario = {
  id: 'game',
  title: 'Video game machine',
  summary: 'A computer with a pixel screen, a keyboard and a score display, running a tiny catching game.',
  tags: ['computer', 'io'],
  tryThese: [
    'Run it, click the keyboard and catch the falling pixel with ← and →.',
    'Speed the clock up or down: the game speeds up too.',
    'Press E and make the paddle wider, or the pixel fall faster.',
    'Add a beep: OUT 5 with a note number when you catch it.',
  ],
  build() {
    return computerBoard(
      'Video game machine',
      {
        hz: 20_000,
        program: catchGame,
        row1: [
          { type: 'rom' },
          { type: 'ram' },
          { type: 'sevenseg', label: 'Score' },
          { type: 'keyboard', label: 'Keyboard' },
        ],
        row2: [
          { type: 'display', label: 'Screen' },
          { type: 'sound', label: 'Sound chip' },
        ],
      },
      (b) => introNote(b, game, 2, 30, 24),
    );
  },
};

const interrupts: Scenario = {
  id: 'interrupts',
  title: 'Interrupts: the timer tick',
  summary:
    'A timer interrupts the CPU four times a second. The handler counts ticks while the main program keeps running.',
  tags: ['computer', 'io'],
  tryThese: [
    'Run it: the LEDs blur, the 7-segment ticks steadily.',
    'Set a breakpoint on tick (Debug tab) to catch an interrupt in the act.',
    'Remove PUSH F and POP F from the handler. What happens to the main loop?',
    'Change RELOAD from 250 to 100.',
  ],
  build() {
    return computerBoard(
      'Timer interrupts',
      {
        hz: 1000,
        program: TIMER_TICK,
        row1: [
          { type: 'rom' },
          { type: 'ram' },
          { type: 'leds', label: 'LEDs' },
          { type: 'sevenseg', label: 'Ticks' },
          { type: 'timer', label: 'Timer' },
          { type: 'irq', label: 'Interrupts' },
        ],
      },
      (b, ids) => {
        const [, , , , timer, irq] = ids.devices as [string, string, string, string, string, string];
        b.wire(ids.clock!, 'CLK', timer, 'CLK');
        b.wire(timer, 'INT', irq, 'IN0');
        introNote(b, interrupts, 2, 28, 26);
      },
    );
  },
};

const busFight: Scenario = {
  id: 'bus-fight',
  title: 'Bus fight',
  summary: 'Two ROMs answer the same addresses with different programs. Both drive the data bus at once.',
  tags: ['computer', 'broken', 'memory'],
  tryThese: [
    'Run it and read the Problems tab: a bus conflict.',
    'Probe the data bus (P): X means two chips disagree.',
    'Delete one ROM: now the other program runs.',
    'Move ROM B to base 0x80 so they stop fighting.',
  ],
  build() {
    return computerBoard(
      'Bus fight',
      {
        hz: 1000,
        program: ledCounter,
        row1: [
          { type: 'rom', label: 'ROM A' },
          { type: 'rom', label: 'ROM B', props: romProps(COUNT_DOWN) },
          { type: 'leds', label: 'LEDs' },
        ],
      },
      (b) => introNote(b, busFight, 2, 28, 26),
    );
  },
};

const power: Scenario = {
  id: 'power',
  title: 'Power budget',
  summary: 'Every chip draws power, and this supply is far too small for all of them.',
  tags: ['computer', 'broken'],
  tryThese: [
    'Run it and watch the brownout glitches. The Problems tab explains.',
    'Select the power supply and compare its load to its capacity.',
    'Delete parts the program doesn’t use until it runs cleanly.',
    'Or raise the capacity until everything settles down.',
  ],
  build() {
    return computerBoard(
      'Power budget',
      {
        hz: 1000,
        psu: { capacity: 18 },
        program: hello,
        row1: [
          { type: 'rom' },
          { type: 'ram' },
          { type: 'leds', label: 'LEDs' },
          { type: 'sevenseg', label: '7-segment' },
          { type: 'switches', label: 'Switches' },
        ],
        row2: [
          { type: 'terminal', label: 'Terminal' },
          { type: 'display', label: 'Display' },
          { type: 'sound', label: 'Sound chip' },
        ],
      },
      (b) => introNote(b, power, 2, 30, 24),
    );
  },
};

const disk: Scenario = {
  id: 'disk',
  title: 'Disk drive',
  summary: 'A slow disk that remembers. The program counts how many times the computer has started.',
  tags: ['computer', 'memory', 'io'],
  tryThese: [
    'Run it, then turn the power supply off and on again. The count survives.',
    'Watch the CPU wait while the disk seeks (the 7-segment is late).',
    'Make the disk slower in its settings (Access time).',
    'Store the count in RAM instead. Does it survive?',
  ],
  build() {
    return computerBoard(
      'Disk drive',
      {
        hz: 10_000,
        program: BOOT_COUNTER,
        row1: [
          { type: 'rom' },
          { type: 'ram' },
          { type: 'sevenseg', label: 'Boots' },
          { type: 'storage', label: 'Disk' },
        ],
        row2: [{ type: 'terminal', label: 'Terminal' }],
      },
      (b) => introNote(b, disk, 2, 30, 24),
    );
  },
};

const latch: Scenario = {
  id: 'latch',
  title: 'One bit of memory',
  summary: 'Two NOR gates feeding each other remember a single bit: the idea behind every memory chip.',
  tags: ['logic', 'memory'],
  tryThese: [
    'Press and hold SET, then let go. Q stays on: it remembers!',
    'Press RESET to forget.',
    'Press both at once and see the warning.',
    'Switch to Slow-mo and watch the signal chase round the loop.',
  ],
  build() {
    const b = new BoardBuilder('One bit of memory');
    const set = b.part('button', 2, 3, {}, 'SET');
    const reset = b.part('button', 2, 12, {}, 'RESET');
    const n1 = b.part('nor', 10, 3);
    const n2 = b.part('nor', 10, 10);
    const q = b.part('lamp', 20, 4, { color: 8 }, 'Q');
    const nq = b.part('lamp', 20, 11, { color: 11 }, 'not Q');
    b.wire(set, 'Y', n1, 'A');
    b.wire(reset, 'Y', n2, 'B');
    b.wire(n1, 'Y', q, 'A');
    b.wire(n2, 'Y', nq, 'A');
    b.wire(n1, 'Y', n2, 'A');
    b.wire(n2, 'Y', n1, 'B');
    introNote(b, latch, 26, 2, 26);
    return b.build();
  },
};

const adder: Scenario = {
  id: 'adder',
  title: 'Gate-level adder',
  summary:
    'Adds two 4-bit numbers with nothing but XOR, AND and OR gates, one column at a time like on paper.',
  tags: ['logic'],
  tryThese: [
    'Turn on A0 and B0 (1 + 1). S1 lights: 10 in binary is 2.',
    'Try 7 + 1 and watch the carry ripple through every column.',
    'Use Slow-mo to see the sum settle gate by gate.',
    'Select one column and press Ctrl+G to make it a chip.',
  ],
  build() {
    const b = new BoardBuilder('Gate-level adder');
    let carry: { part: string; port: string } | null = null;
    for (let i = 0; i < 4; i++) {
      const y = 2 + i * 11;
      const a = b.part('toggle', 2, y, {}, `A${i}`);
      const bb = b.part('toggle', 2, y + 5, {}, `B${i}`);
      const x1 = b.part('xor', 10, y);
      const g = b.part('and', 10, y + 5);
      b.wire(a, 'Y', x1, 'A');
      b.wire(bb, 'Y', x1, 'B');
      b.wire(a, 'Y', g, 'A');
      b.wire(bb, 'Y', g, 'B');
      const s = b.part('lamp', 36, y + 1, { color: 9 }, `S${i}`);
      if (!carry) {
        b.wire(x1, 'Y', s, 'A');
        carry = { part: g, port: 'Y' };
        continue;
      }
      const x2 = b.part('xor', 18, y);
      const p = b.part('and', 18, y + 5);
      const o = b.part('or', 26, y + 6);
      b.wire(x1, 'Y', x2, 'A');
      b.wire(carry.part, carry.port, x2, 'B');
      b.wire(x1, 'Y', p, 'A');
      b.wire(carry.part, carry.port, p, 'B');
      b.wire(g, 'Y', o, 'A');
      b.wire(p, 'Y', o, 'B');
      b.wire(x2, 'Y', s, 'A');
      carry = { part: o, port: 'Y' };
    }
    const c = b.part('lamp', 36, 45, { color: 11 }, 'Carry');
    b.wire(carry!.part, carry!.port, c, 'A');
    introNote(b, adder, 42, 2, 26);
    return b.build();
  },
};

const counting: Scenario = {
  id: 'counting',
  title: 'Counting clock',
  summary: 'A clock drives a 4-bit counter. Lamps show the count in binary, a digit shows it in hex.',
  tags: ['logic'],
  tryThese: [
    'Run it and read the lamps as a binary number.',
    'Set the clock to Manual and click it to count by hand.',
    'Chain a second counter from CO to count to 255.',
    'Rebuild the counter from T flip-flops.',
  ],
  build() {
    const b = new BoardBuilder('Counting clock');
    const psu = b.part('psu', 2, 12, { capacity: 10 }, 'Power supply');
    const clock = b.part('clock', 2, 4, { hz: 2 }, 'Clock');
    const one = b.part('constant', 11, 2, { value: 1 }, 'Enable');
    const zero = b.part('constant', 11, 9, { value: 0 }, 'Clear');
    const counter = b.part('counter', 16, 3, { width: 4 }, 'Counter');
    const digit = b.part('hexdigit', 34, 2, { width: 4 }, 'Hex');
    const split = b.part('splitter', 26, 8, { width: 4, mode: 'split' });
    b.wire(psu, 'PWR', clock, 'PWR');
    b.wire(clock, 'CLK', counter, 'CLK');
    b.wire(one, 'Y', counter, 'EN');
    b.wire(zero, 'Y', counter, 'CLR');
    b.wire(counter, 'Q', digit, 'A');
    b.wire(counter, 'Q', split, 'BUS');
    for (let i = 0; i < 4; i++) {
      const lamp = b.part('lamp', 34, 16 - i * 3, { color: 15 }, `bit ${i}`);
      b.wire(split, `B${i}`, lamp, 'A');
    }
    introNote(b, counting, 42, 2, 26);
    return b.build();
  },
};

const chips: Scenario = {
  id: 'chips',
  title: 'Chips inside chips',
  summary:
    'Two half adders make a full adder; two full adders make a 2-bit adder. Double-click a chip to look inside.',
  tags: ['logic', 'chips'],
  tryThese: [
    'Double-click a Full adder, then a Half adder inside it. Esc climbs back out.',
    'Edit the half adder once: every copy changes.',
    'Add a third full adder to make it 3 bits wide.',
    'Package your own circuit: select parts and press Ctrl+G.',
  ],
  build() {
    const b = new BoardBuilder('Chips inside chips');
    b.chip(HALF_ADDER);
    b.chip(FULL_ADDER);
    const a0 = b.part('toggle', 2, 2, {}, 'A0');
    const b0 = b.part('toggle', 2, 6, {}, 'B0');
    const a1 = b.part('toggle', 2, 14, {}, 'A1');
    const b1 = b.part('toggle', 2, 18, {}, 'B1');
    const cin = b.part('constant', 10, 10, { value: 0 }, 'Carry in');
    const f0 = b.part('chip', 14, 2, { def: 'full-adder' }, 'Full adder 0');
    const f1 = b.part('chip', 14, 14, { def: 'full-adder' }, 'Full adder 1');
    const s0 = b.part('lamp', 24, 2, { color: 9 }, 'S0');
    const s1 = b.part('lamp', 24, 14, { color: 9 }, 'S1');
    const co = b.part('lamp', 24, 20, { color: 11 }, 'Carry');
    b.wire(a0, 'Y', f0, 'A');
    b.wire(b0, 'Y', f0, 'B');
    b.wire(cin, 'Y', f0, 'CI');
    b.wire(f0, 'S', s0, 'A');
    b.wire(a1, 'Y', f1, 'A');
    b.wire(b1, 'Y', f1, 'B');
    b.wire(f0, 'CO', f1, 'CI');
    b.wire(f1, 'S', s1, 'A');
    b.wire(f1, 'CO', co, 'A');
    introNote(b, chips, 32, 2, 26);
    return b.build();
  },
};

export const SCENARIOS: Scenario[] = [
  minimal,
  game,
  broken,
  twoRam,
  interrupts,
  disk,
  busFight,
  power,
  adder,
  latch,
  counting,
  chips,
];

export function scenario(id: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}

/** Scenario programs, for tests and the Field Guide. */
export const SCENARIO_PROGRAMS = { MEMORY_TEST, IT_WORKS, TIMER_TICK, BOOT_COUNTER, COUNT_DOWN };
/** The chips the scenarios use (the Field Guide borrows them). */
export const SCENARIO_CHIPS = { HALF_ADDER, FULL_ADDER };

export { addComputer };
