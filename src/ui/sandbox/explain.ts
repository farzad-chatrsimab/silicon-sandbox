/**
 * "Explain this": a short, plain-language account of what a part does and how it fits
 * into a computer. The Field Guide has the long versions; these are the inspector's
 * quick answers.
 */
import { clockHz, type PartDef, type Props } from '../../engine';

export interface Explanation {
  /** What it is for, in one or two sentences. */
  what: string;
  /** How it works inside. */
  how: string;
  /** Something to try with it. */
  tryIt?: string;
  /** A truth table for gates: header row then rows of 0/1. */
  table?: { head: string[]; rows: number[][] };
}

const TEXT: Record<string, Omit<Explanation, 'table'>> = {
  cpu: {
    what: 'The brain of the computer. It fetches instructions from memory one byte at a time, decodes them and carries them out.',
    how: 'Every clock tick runs one micro-step: put an address on the address bus, read or write a byte on the data bus, or do arithmetic in the ALU. A whole instruction takes several ticks. A and B hold values, PC points at the next instruction and SP at the top of the stack.',
    tryIt:
      'Pull out the clock wire and watch it freeze mid-instruction. Overclock it past 1 MHz and see what happens.',
  },
  clock: {
    what: 'The heartbeat. Each tick lets the CPU and flip-flops take one step forward.',
    how: 'It flips its CLK pin between 0 and 1 at the chosen frequency. Parts act on the rising edge, the moment it goes from 0 to 1. At “Manual” it only ticks when you click it, so you can follow every step.',
    tryIt: 'Set it to 1 Hz and watch the bus packets crawl, then crank it up.',
  },
  psu: {
    what: 'Gives every powered part its electricity.',
    how: 'Each part draws a number of power units. If they draw more than its capacity the voltage sags (a brownout) and parts start to misbehave; past 1.5× its capacity the supply trips and everything goes dark.',
    tryIt: 'Shrink the capacity while a program runs and watch the brownout glitches.',
  },
  rom: {
    what: 'Read-only memory: the program lives here and survives power-off.',
    how: 'When the CPU puts an address in its range on the address bus and asks to read, the ROM puts the byte stored there on the data bus. Writes are ignored.',
    tryIt: 'Move its base address so it no longer starts at 0x00 and see what the CPU runs instead.',
  },
  ram: {
    what: 'Working memory for variables and the stack. It forgets everything when the power goes off.',
    how: 'It answers reads and writes for addresses in its range. The CPU’s stack (CALL, RET, PUSH, POP) lives at the top of RAM and grows down.',
    tryIt: 'Set “Power-on contents” to random garbage to see why programs should clear their variables.',
  },
  leds: {
    what: 'Eight lights that show one byte in binary.',
    how: 'Writing a byte to its address latches it; each bit drives one LED (bit 7 on the left). The same bits come out of its Q pins, so it can feed gate circuits too.',
  },
  sevenseg: {
    what: 'A number display made of seven-segment digits.',
    how: 'Write a byte to its address and it shows it in hex, decimal or signed decimal, depending on its mode.',
  },
  terminal: {
    what: 'A text screen. Programs print to it one character at a time.',
    how: 'Write an ASCII code to its address to print a character. 10 starts a new line, 13 goes back to the start of the line, 12 clears the screen and 8 is backspace.',
  },
  display: {
    what: 'A 32×32 pixel screen with 16 colours.',
    how: 'Set its X and Y registers, then write a colour (0–15) to COLOR to plot a pixel there. Writing 0x80 plus a colour to CTRL clears the screen to that colour.',
  },
  keyboard: {
    what: 'Lets programs read the keys you press.',
    how: 'Key presses wait in a small queue. Reading its address returns the next key code (0 when empty). Its INT pin goes high while keys are waiting, which can trigger an interrupt.',
  },
  switches: {
    what: 'Eight switches the CPU can read as one byte.',
    how: 'Reading its address returns the switch positions as a byte. Wire a logic signal to one of its D pins and that signal replaces the switch.',
    tryIt: 'Click the switches while the program runs.',
  },
  sound: {
    what: 'A one-voice chiptune synthesiser: square, triangle, pulse or noise.',
    how: 'Write a note (1–96, 0 for silence) to NOTE to play it. CTRL picks the wave, how quiet it is and whether notes fade out.',
  },
  storage: {
    what: 'A slow “disk” of 16 blocks × 16 bytes that keeps its data with the power off.',
    how: 'Choose a block, wait while it seeks (STATUS shows busy), then read or write bytes one by one through DATA. Its contents are saved with the board.',
  },
  timer: {
    what: 'Counts ticks on its CLK pin and can interrupt the CPU when it runs out.',
    how: 'It counts down from RELOAD. At zero it starts over and “expires”; with interrupts on it raises its INT pin.',
  },
  irq: {
    what: 'Collects interrupt requests from up to four devices and interrupts the CPU for them.',
    how: 'A rising edge on an enabled input (see MASK) interrupts the CPU at the end of the current instruction. Input n jumps to VECTOR + 2·n, where your handler starts.',
  },
  cache: {
    what: 'A small fast memory between the CPU and slow memory.',
    how: 'It keeps copies of recently used bytes. A hit is answered at once; a miss has to fetch the line from the slow memory behind it.',
    tryIt: 'Give the ROM wait states, then add a cache and compare how many cycles a program takes.',
  },
  and: {
    what: 'Outputs 1 only when all its inputs are 1.',
    how: 'Like switches in series: current flows only if every switch is closed.',
  },
  or: {
    what: 'Outputs 1 when any input is 1.',
    how: 'Like switches in parallel: any closed switch lets current through.',
  },
  not: {
    what: 'Flips its input: 0 becomes 1, 1 becomes 0.',
    how: 'Also called an inverter. Wire its output back to its input and it can never settle: it oscillates until the simulator gives up and marks the wire unknown.',
    tryIt: 'Connect Y back to A and watch it buzz.',
  },
  nand: {
    what: 'AND followed by NOT: outputs 0 only when all inputs are 1.',
    how: 'NAND is universal: every other gate (and a whole computer) can be built from NANDs alone.',
  },
  nor: {
    what: 'OR followed by NOT: outputs 1 only when all inputs are 0.',
    how: 'Two NOR gates cross-wired make a latch that remembers one bit.',
    tryIt: 'Cross-wire two NOR gates and you have built memory.',
  },
  xor: {
    what: 'Outputs 1 when its inputs differ (an odd number of 1s).',
    how: 'It is the “sum” bit of binary addition: 1 + 1 = 0, carry 1.',
  },
  toggle: { what: 'A switch you click to send a steady 0 or 1.', how: 'Its Y pin outputs 1 while it is on.' },
  button: {
    what: 'Outputs 1 only while you hold it down.',
    how: 'Good for clocking flip-flops by hand or as a reset.',
  },
  lamp: {
    what: 'Lights up when its input is 1.',
    how: 'It stays dark at 0, and shows “?” when its input is unknown or nothing drives it.',
  },
  constant: {
    what: 'A fixed value: a permanent 0 or 1 (or a multi-bit number).',
    how: 'Use it to tie unused inputs to a known level.',
  },
  hexdigit: {
    what: 'Shows a 4-bit bus as one hex digit (0–F).',
    how: 'Great for watching counters and registers.',
  },
  dff: {
    what: 'Remembers one bit. On each rising clock edge it copies D to Q.',
    how: 'Between edges Q holds still, whatever D does. That makes it the basic building block of registers and counters.',
  },
  tff: {
    what: 'Flips its output on each rising clock edge while T is 1.',
    how: 'Chain them (each Q clocking the next) and you get a binary counter that halves the frequency at each stage.',
  },
  jkff: {
    what: 'A flip-flop that can set, reset, hold or toggle.',
    how: 'J=1 sets, K=1 resets, both 1 toggles, both 0 holds, all on the clock edge.',
  },
  srlatch: {
    what: 'Remembers one bit without a clock: S sets it, R resets it.',
    how: 'It behaves like two cross-coupled NOR gates. Setting both at once is the “forbidden” state.',
  },
  register: {
    what: 'Stores a whole byte (or a narrower word).',
    how: 'When LD is 1 (or left unwired), the rising clock edge copies the D bus into Q. CLR empties it.',
  },
  mux: {
    what: 'A data selector: picks one of its inputs and sends it to Y.',
    how: 'SEL is the number of the input to pass through.',
  },
  decoder: {
    what: 'Turns a binary number into one active output line.',
    how: 'With EN high, input n raises output Yn. Address decoders use this to pick which chip answers.',
  },
  adder: {
    what: 'Adds two numbers in binary.',
    how: 'Each bit adds A, B and the carry in, producing a sum bit and a carry out to the next bit.',
  },
  counter: {
    what: 'Counts clock ticks in binary.',
    how: 'When EN is 1 (or left unwired) each rising edge adds one. CO is 1 while the count is at its maximum, so you can chain counters.',
  },
  splitter: {
    what: 'Splits a bus into single bits, or joins bits into a bus.',
    how: 'Bit 0 is the least significant bit.',
  },
  bustap: {
    what: 'Listens to an address or data bus and splits its value into 8 logic bits.',
    how: 'It never drives the bus, so it is safe anywhere. Use it to build your own address decoding or to watch the bus with lamps.',
  },
  junction: {
    what: 'A solder dot where wires meet and branch.',
    how: 'Everything connected to it is one net: the same signal everywhere.',
  },
  pin: {
    what: 'Marks an input or output of a custom chip.',
    how: 'Each pin inside the chip becomes a pin on the chip’s outline.',
  },
  chip: {
    what: 'A custom chip: a whole circuit packaged as one part.',
    how: 'Its pins connect to the Chip Pin parts inside its design.',
  },
};

const GATES: Record<string, (a: number, b: number) => number> = {
  and: (a, b) => a & b,
  or: (a, b) => a | b,
  nand: (a, b) => (a & b) ^ 1,
  nor: (a, b) => (a | b) ^ 1,
  xor: (a, b) => a ^ b,
};

export function explain(type: string, def: PartDef | undefined, props: Props): Explanation {
  const base = TEXT[type] ?? { what: def?.blurb ?? 'A part.', how: '' };
  const out: Explanation = { ...base };
  const gate = GATES[type];
  if (gate) {
    out.table = {
      head: ['A', 'B', 'Y'],
      rows: [0, 1, 2, 3].map((i) => [i >> 1, i & 1, gate(i >> 1, i & 1)]),
    };
  } else if (type === 'not') {
    out.table = {
      head: ['A', 'Y'],
      rows: [
        [0, 1],
        [1, 0],
      ],
    };
  }
  if (type === 'clock') {
    const hz = clockHz(props);
    if (hz > 1_000_000)
      out.how += ` It is set above 1 MHz, faster than the CPU is rated for: expect glitches.`;
  }
  return out;
}
