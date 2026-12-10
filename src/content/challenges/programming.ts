/** Programming challenges: a code lock, a tiny smiley, a fast multiplier. */
import { computerBoard } from '../../boards/computer';
import { noteHeight } from '../../boards/layout';
import {
  Display,
  DISPLAY_SIZE,
  Keyboard,
  Leds,
  SevenSeg,
  type Board,
  type Cpu,
  type Machine,
} from '../../engine';
import { example } from '../../programs';
import { boot, fail, InstructionLog, needCpu, needPart, run, whyNoRun } from './harness';
import type { Challenge, CheckLine } from './types';

function withNote(name: string, spec: Parameters<typeof computerBoard>[1], text: string): Board {
  return computerBoard(name, spec, (b, ids) =>
    b.note(2, ids.bounds.h + 1, 30, noteHeight(text, 30), text, 9),
  );
}

// ------------------------------------------------------------------ secret code lock

const LOCK_START = `; SECRET CODE LOCK
; Make a lock: typing 2 5 8 0 on the keyboard lights all eight LEDs.
; A wrong key starts the code again. For now it only shows the keys.

KEYS    = 1
LEDS    = 2
TERM    = 4

wait:   IN  KEYS            ; 0 means no key is waiting
        CMP #0
        JZ  wait
        OUT TERM            ; show the key on the terminal
        ; your lock goes here: was it the right digit?
        JMP wait
`;

const LOCK_TESTS: { keys: string; open: boolean; what: string }[] = [
  { keys: '2580', open: true, what: '2580' },
  { keys: '2508', open: false, what: '2508' },
  { keys: '72580', open: true, what: '7, then 2580' },
  { keys: '25980', open: false, what: '25, a wrong 9, then 80' },
  { keys: '2592580', open: true, what: '259, then 2580' },
];

const KEYS_PORT = 1;

/** Type `keys` one at a time, letting the program read each before the next. */
function typeKeys(m: Machine, cpu: Cpu, kb: Keyboard, keys: string, log: InstructionLog): void {
  for (const ch of keys) {
    kb.press(ch.charCodeAt(0));
    const end = run(m, cpu, { each: log.each, until: () => kb.buffer.length === 0, maxEvents: 600_000 });
    if (end !== 'done') {
      const stuck = whyNoRun(cpu, end);
      if (stuck) fail(stuck);
      if (end === 'halted') fail(`After the key ${ch}, the CPU stopped at HLT and read no more keys.`);
      fail(`The program never read the key ${ch}. Read the keyboard with IN ${KEYS_PORT}.`);
    }
    // Give it time to act on the key before the next one.
    let n = 0;
    run(m, cpu, {
      each: (c) => {
        log.each(c);
        n++;
      },
      until: () => n >= 150,
      maxEvents: 300_000,
    });
  }
}

const codeLock: Challenge = {
  id: 'code-lock',
  title: 'Secret code lock',
  kind: 'programming',
  difficulty: 2,
  goal: 'Light all eight LEDs when someone types the secret code 2580, and not otherwise.',
  rules: `Program a lock. When the keys **2, 5, 8, 0** are typed in that order, light **all eight LEDs**. A wrong key means starting the code again.

- The checker types five sequences on the keyboard (each on a freshly started computer) and looks at the LEDs afterwards: the right code, the right digits in the wrong order, the code after a stray key, a code broken by a wrong key, and the code typed again after a mistake.
- Light some LEDs along the way if you like: only all eight lit counts as open.
- **Score:** how many different instructions your program runs. Fewer is better.`,
  hints: [
    'Keep track of how many digits have been right so far. A wrong key sets it back to zero.',
    'Put the code in memory with .byte and keep a pointer to the next digit you expect. LDA [B] loads the byte B points at.',
    'CMP only compares A with B or a number, so: store the key, load the expected digit, then LDB the key and CMP B. Wrong? Jump back to where the pointer is reset.',
  ],
  related: ['op-in', 'op-cmp', 'loops-and-jumps', 'ascii', 'keyboard'],
  score: { one: 'instruction', many: 'instructions', what: 'different instructions your program runs' },
  par: 19,
  starter: () =>
    withNote(
      'Secret code lock',
      {
        hz: 2000,
        program: LOCK_START,
        row1: [
          { type: 'rom' },
          { type: 'ram' },
          { type: 'keyboard', label: 'Keyboard' },
          { type: 'leds', label: 'LEDs' },
        ],
        row2: [{ type: 'terminal', label: 'Terminal' }],
      },
      'Secret code lock: when someone types 2 5 8 0 on the keyboard, light all eight LEDs. A wrong key starts the code again. Press E to write the program.',
    ),
  check(b) {
    const kbPart = needPart(b, 'keyboard', 'a keyboard');
    const ledsPart = needPart(b, 'leds', 'the LEDs');
    const log = new InstructionLog();
    const lines: CheckLine[] = [];
    for (const t of LOCK_TESTS) {
      const m = boot(b);
      const cpu = needCpu(b, m);
      const kb = m.part<Keyboard>(kbPart.id);
      if (!(kb instanceof Keyboard) || !kb.powered)
        fail('The keyboard has no power: wire its PWR pin to the power supply.');
      typeKeys(m, cpu, kb, t.keys, log);
      log.finish(cpu);
      const leds = m.part<Leds>(ledsPart.id);
      const value = leds instanceof Leds ? leds.value : 0;
      const open = value === 0xff;
      const ok = open === t.open;
      lines.push({
        ok,
        text: `Typed ${t.what}: ${open ? 'open' : 'closed'}${ok ? '' : `, should be ${t.open ? 'open' : 'closed'}`}`,
      });
      if (!ok)
        fail(
          t.open
            ? `Typing ${t.what} should open the lock (all eight LEDs on), but the LEDs show ${value.toString(2).padStart(8, '0')}.`
            : `Typing ${t.what} opened the lock, but it should stay closed.`,
          lines,
        );
    }
    const n = log.seen.size;
    return { ok: true, score: n, message: `The lock works, using ${n} different instructions.`, lines };
  },
};

// ------------------------------------------------------------------ smiley

const SMILEY = [
  '..####..',
  '.#....#.',
  '#.#..#.#',
  '#......#',
  '#.#..#.#',
  '#..##..#',
  '.#....#.',
  '..####..',
];

/** The display as rows of `#` (not the background colour) and `.`, cropped to what's drawn. */
function drawn(pixels: Uint8Array): { rows: string[]; lit: number } {
  const counts = new Map<number, number>();
  for (const c of pixels) counts.set(c, (counts.get(c) ?? 0) + 1);
  const bg = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  let x0 = DISPLAY_SIZE;
  let y0 = DISPLAY_SIZE;
  let x1 = -1;
  let y1 = -1;
  let lit = 0;
  for (let y = 0; y < DISPLAY_SIZE; y++) {
    for (let x = 0; x < DISPLAY_SIZE; x++) {
      if (pixels[y * DISPLAY_SIZE + x] === bg) continue;
      lit++;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  const rows: string[] = [];
  for (let y = y0; y <= y1; y++) {
    let row = '';
    for (let x = x0; x <= x1; x++) row += pixels[y * DISPLAY_SIZE + x] === bg ? '.' : '#';
    rows.push(row);
  }
  return { rows, lit };
}

const smiley: Challenge = {
  id: 'smiley',
  title: 'Smiley in under 20',
  kind: 'programming',
  difficulty: 2,
  goal: 'Draw the smiley on the screen with a program that runs fewer than 20 different instructions.',
  rules: `Draw this smiley on the pixel display, then stop with **HLT**. The program you start with draws it already, using 33 different instructions. Do it in **under 20** to solve the challenge.

- The smiley can go anywhere on the screen, in any colours, on any one background colour. Nothing else may be drawn.
- Only instructions that actually run count: data (.byte) and lines that never run are free.
- **Score:** how many different instructions your program runs. Fewer is better.`,
  hints: [
    'The display has a mode where X moves right by itself after every pixel: write 1 to its CTRL register (0xF3).',
    'A loop that plots from a table is shorter than code for each pixel. What is the least the table needs to say per pixel?',
    'Try a table of the 26 lit pixels as x, y pairs, and a loop that copies each pair to X and Y and plots it. The colour can be anything: even the y value you just loaded.',
  ],
  related: ['display', 'loops-and-jumps', 'op-shl', 'op-lda'],
  score: { one: 'instruction', many: 'instructions', what: 'different instructions your program runs' },
  par: 15,
  pass: 19,
  picture: SMILEY,
  starter: () =>
    withNote(
      'Smiley in under 20',
      {
        hz: 5000,
        program: example('sprite')!.source,
        row1: [{ type: 'rom' }, { type: 'ram' }],
        row2: [{ type: 'display', label: 'Screen' }],
      },
      'Smiley in under 20: this program draws a smiley with 33 different instructions. Draw the same smiley with fewer than 20, ending with HLT. Press E to edit it.',
    ),
  check(b) {
    const m = boot(b);
    const cpu = needCpu(b, m);
    const screenPart = needPart(b, 'display', 'the pixel display');
    const screen = m.part<Display>(screenPart.id);
    if (!(screen instanceof Display) || !screen.powered) fail('The display has no power.');
    const log = new InstructionLog();
    const end = run(m, cpu, { each: log.each, maxEvents: 3_000_000 });
    if (end !== 'halted') {
      const stuck = whyNoRun(cpu, end);
      if (stuck) fail(stuck);
      fail(
        `The program was still running after ${cpu.instructions} instructions. End it with HLT once the smiley is drawn.`,
      );
    }
    const n = log.finish(cpu);
    const { rows, lit } = drawn(screen.pixels);
    const want = { label: 'The smiley', rows: SMILEY };
    if (!lit) fail('The screen is blank: nothing was drawn.', undefined, [want]);
    const same = rows.length === SMILEY.length && rows.every((r, i) => r === SMILEY[i]);
    if (!same) {
      const size = `${rows[0]!.length}×${rows.length}`;
      fail(
        rows.length === 8 && rows[0]!.length === 8
          ? `Close: the picture is the right size, but ${rows.filter((r, i) => r !== SMILEY[i]).length} of its rows differ from the smiley.`
          : `That isn't the smiley yet: you drew ${lit} ${lit === 1 ? 'pixel' : 'pixels'} in a ${size} area. The smiley has 26 pixels in an 8×8 square.`,
        undefined,
        [{ label: 'Your screen', rows }, want],
      );
    }
    return {
      ok: true,
      score: n,
      message: `A smiley, drawn with ${n} different instructions.`,
      lines: [
        { ok: true, text: 'The screen shows the smiley' },
        { ok: true, text: `Instructions that ran: ${n}` },
      ],
      pictures: [{ label: 'Your screen', rows }],
    };
  },
};

// ------------------------------------------------------------------ multiplier

const MULTIPLY_START = `; MULTIPLIER
; The left four switches are one number (0-15), the right four another.
; Show them multiplied on the display, then stop with HLT.
; This version adds in a loop: right, but slow for big numbers.

SWITCHES = 0
SEG     = 3
X       = 0x80              ; the left number: how many times to add
Y       = 0x81              ; the right number: what to add
TOTAL   = 0x82

        IN  SWITCHES
        AND #0x0F           ; keep the right four switches
        STA Y
        IN  SWITCHES
        SHR                 ; slide the left four over to the right
        SHR
        SHR
        SHR
        STA X
        LDI 0
        STA TOTAL
loop:   LDA X               ; anything left to add?
        CMP #0
        JZ  done
        SUB #1
        STA X
        LDB Y
        LDA TOTAL
        ADD B
        STA TOTAL
        JMP loop
done:   LDA TOTAL
        OUT SEG
        HLT
`;

const PRODUCTS: [number, number][] = [
  [3, 5],
  [0, 9],
  [7, 1],
  [6, 7],
  [12, 11],
  [15, 15],
];

const multiplier: Challenge = {
  id: 'multiplier',
  title: 'Fast multiplier',
  kind: 'programming',
  difficulty: 3,
  goal: 'Multiply the two numbers on the switches in as few clock ticks as you can.',
  rules: `The left four switches are one number and the right four another (each 0 to 15). Show the two **multiplied** on the 7-segment display, then stop with **HLT**. The CPU has no multiply instruction, so you have to build one in software.

- The checker runs your program six times, from power-on, with different numbers on the switches: ${PRODUCTS.map(([a, c]) => `${a} × ${c}`).join(', ')}.
- The program you start with works, but adding over and over is slow when the numbers are big. Get all six runs **under 2000 ticks** to solve it.
- **Score:** clock ticks for all six runs together. Fewer is faster.`,
  hints: [
    'Multiplying by 15 means adding 15 times. How do you multiply by 10 on paper without adding ten times?',
    'Binary makes long multiplication easy: for each 1 bit of one number, add the other number, shifted left by that bit’s place. At most four additions.',
    'Test the left four switch bits one by one (AND #0x10, then #0x20…) and add the right number, doubled each time (LDA B, ADD B). Written out four times with no loop, it comes in under 1000 ticks. Faster still: a×b = ⌊(a+b)²/4⌋ − ⌊(a−b)²/4⌋, from a small table.',
  ],
  related: ['binary', 'binary-addition', 'op-shl', 'op-shr', 'op-jc', 'timing'],
  score: { one: 'clock tick', many: 'clock ticks', what: 'CPU clock ticks over all six runs' },
  par: 1000,
  pass: 1999,
  starter: () =>
    withNote(
      'Fast multiplier',
      {
        hz: 1000,
        program: MULTIPLY_START,
        row1: [
          { type: 'rom' },
          { type: 'ram' },
          { type: 'switches', label: 'Switches', props: { value: 0x67 } },
          { type: 'sevenseg', label: 'Display', props: { mode: 'dec' } },
        ],
      },
      'Fast multiplier: the switches hold two numbers (left four, right four). Show them multiplied on the display, then HLT. This program works, but slowly: make it fast!',
    ),
  check(b) {
    const swPart = needPart(b, 'switches', 'the switches');
    const segPart = needPart(b, 'sevenseg', 'the 7-segment display');
    let total = 0;
    const lines: CheckLine[] = [];
    for (const [x, y] of PRODUCTS) {
      const m = boot(b);
      const cpu = needCpu(b, m);
      m.setProps(swPart.id, { ...swPart.props, value: (x << 4) | y });
      const end = run(m, cpu, { maxEvents: 1_500_000 });
      if (end !== 'halted') {
        const stuck = whyNoRun(cpu, end);
        if (stuck) fail(stuck);
        fail(`With ${x} and ${y} on the switches, the program never reached HLT.`, lines);
      }
      const seg = m.part<SevenSeg>(segPart.id);
      const got = seg instanceof SevenSeg ? seg.value : -1;
      const ok = got === x * y;
      lines.push({
        ok,
        text: `${x} × ${y}: shows ${got}${ok ? '' : `, should be ${x * y}`} (${cpu.cycles} ticks)`,
      });
      if (!ok)
        fail(
          `With ${x} and ${y} on the switches the display shows ${got}, but ${x} × ${y} = ${x * y}.`,
          lines,
        );
      total += cpu.cycles;
    }
    return { ok: true, score: total, message: `All six products are right, in ${total} clock ticks.`, lines };
  },
};

export const PROGRAMMING_CHALLENGES: Challenge[] = [codeLock, smiley, multiplier];
