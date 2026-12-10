/** Challenges about the machine itself: strip a computer down, repair a broken one. */
import { computerBoard } from '../../boards/computer';
import { noteHeight } from '../../boards/layout';
import { Leds, Terminal } from '../../engine';
import { brokenComputer } from '../scenarios';
import {
  boardChanges,
  boot,
  fail,
  list,
  needCpu,
  needPart,
  partName,
  realParts,
  run,
  whyNoRun,
} from './harness';
import type { Challenge } from './types';

// ------------------------------------------------------------------ bare bones

const COUNTER = `; COUNT ON THE LEDS
; Counts 1, 2, 3... on the LEDs and the display. The count lives in RAM,
; and a subroutine (CALL) shows it.

LEDS    = 2
SEG     = 3
COUNT   = 0x80              ; a byte of RAM

        LDI 0
        STA COUNT
loop:   LDA COUNT
        ADD #1
        STA COUNT
        CALL show
        JMP loop

show:   OUT LEDS
        OUT SEG
        RET
`;

/** True if `values` contains 1, 2, 3, 4 one after another. */
function counted(values: number[]): boolean {
  for (let i = 0; i + 3 < values.length; i++) {
    if (values[i] === 1 && values[i + 1] === 2 && values[i + 2] === 3 && values[i + 3] === 4) return true;
  }
  return false;
}

const bareBones: Challenge = {
  id: 'bare-bones',
  title: 'Bare bones',
  kind: 'hardware',
  difficulty: 1,
  goal: 'Strip this computer down to 8 parts or fewer that still count 1, 2, 3, 4 on the LEDs.',
  rules: `This computer counts on its LEDs, and has lots of parts it doesn't really need. Take away everything you can: it must still count **1, 2, 3, 4** on the **LEDs**.

- You may change anything: delete parts, rewire, rewrite the program (press E).
- Junctions don't count, so rewire as you like.
- **8 parts or fewer** solves it. How far can you go?
- **Score:** how many parts are left. Fewer is better.`,
  hints: [
    'Which chips does the program never use? Delete one, press Run, and see if it still counts.',
    'The RAM holds the count and the stack for CALL. Could the count live in register A instead, with no CALL?',
    'A CPU, its clock, a power supply, a ROM and the LEDs: five parts can do it. The program needs just four instructions: LDI 1, then a loop of OUT 2, ADD #1 and JMP.',
  ],
  related: ['what-is-a-computer', 'cpu', 'psu', 'rom', 'leds', 'op-out'],
  score: { one: 'part', many: 'parts', what: 'parts on the board (junctions don’t count)' },
  par: 5,
  pass: 8,
  starter: () =>
    computerBoard(
      'Bare bones',
      {
        hz: 40,
        program: COUNTER,
        row1: [
          { type: 'rom' },
          { type: 'ram' },
          { type: 'leds', label: 'LEDs' },
          { type: 'sevenseg', label: 'Display', props: { mode: 'dec' } },
          { type: 'switches', label: 'Switches' },
          { type: 'keyboard', label: 'Keyboard' },
        ],
        row2: [
          { type: 'terminal', label: 'Terminal' },
          { type: 'sound', label: 'Sound chip' },
        ],
      },
      (b, ids) => {
        const text =
          'Bare bones: this computer counts on its LEDs. How few parts does it really need? Delete everything you can, keep it counting 1, 2, 3, 4 on the LEDs, then press Check.';
        b.note(2, ids.bounds.h + 1, 30, noteHeight(text, 30), text, 9);
      },
    ),
  check(b) {
    const m = boot(b);
    const cpu = needCpu(b, m);
    const ledsPart = needPart(b, 'leds', 'the LEDs');
    const leds = m.part<Leds>(ledsPart.id);
    if (!(leds instanceof Leds) || !leds.powered)
      fail('The LEDs have no power: wire their PWR pin to the power supply.');
    const values = [leds.value];
    const end = run(m, cpu, {
      each: () => {
        if (leds.value !== values[values.length - 1]) values.push(leds.value);
      },
      until: () => counted(values),
      maxEvents: 2_000_000,
    });
    if (end !== 'done') {
      const stuck = whyNoRun(cpu, end);
      if (stuck) fail(stuck);
      const shown = values.slice(0, 10).join(', ') + (values.length > 10 ? '…' : '');
      fail(
        `The LEDs never counted 1, 2, 3, 4. They showed ${shown}${end === 'halted' ? ', then the CPU stopped at HLT' : ''}.`,
      );
    }
    const parts = realParts(b);
    const names = parts.map((p) => p.label || partName(p.type));
    return {
      ok: true,
      score: parts.length,
      message: `It still counts, with ${parts.length} parts.`,
      lines: [
        { ok: true, text: 'The LEDs counted 1, 2, 3, 4' },
        { ok: true, text: `Parts left: ${list(names)}` },
      ],
    };
  },
};

// ------------------------------------------------------------------ repair shop

const repairShop: Challenge = {
  id: 'repair-shop',
  title: 'Repair shop',
  kind: 'hardware',
  difficulty: 2,
  goal: 'This computer should print IT WORKS! on its terminal. Find its four faults and fix them.',
  rules: `This computer should print **IT WORKS!** on its terminal. Four things are wrong with it. Find them and fix them, like a repair technician: change only what is broken.

- Anything goes, but every change counts against you.
- **Score:** how many changes you made. Each part added, removed or set differently, and each wire added or removed, is one change. Moving things around is free.`,
  hints: [
    'Press Run and open the Problems tab: some faults announce themselves. Others you find by probing wires and reading settings.',
    'Check that every part has power and the CPU gets a clock, that every chip sits at the address the program uses, and that the power supply is big enough.',
    'The faults: a missing wire (Clock to CPU), a power supply too small for its load, a RAM chip at the wrong address (the stack lives at 0xEF and below), and a terminal at the wrong port (the program prints to port 4).',
  ],
  related: ['problems', 'memory-map', 'io-ports', 'psu', 'stack'],
  score: {
    one: 'change',
    many: 'changes',
    what: 'parts added, removed or re-set, and wires added or removed',
  },
  par: 4,
  starter: brokenComputer,
  check(b) {
    const m = boot(b);
    const cpu = needCpu(b, m);
    const termPart = needPart(b, 'terminal', 'the terminal');
    const term = m.part<Terminal>(termPart.id);
    if (!(term instanceof Terminal)) fail('The terminal is missing.');
    const works = () => term.lines().some((line) => line.includes('IT WORKS!'));
    const end = run(m, cpu, { until: works, maxEvents: 2_000_000 });
    if (end !== 'done') {
      const stuck = whyNoRun(cpu, end);
      if (stuck) fail(stuck);
      if (!term.powered) fail('The terminal has no power, so it can’t show anything.');
      fail('The terminal doesn’t say IT WORKS! yet. Run it and look at the Problems tab for clues.');
    }
    const changes = boardChanges(brokenComputer(), b);
    return {
      ok: true,
      score: changes.length,
      message: `IT WORKS! Repaired with ${changes.length} ${changes.length === 1 ? 'change' : 'changes'}.`,
      lines: [
        { ok: true, text: 'The terminal says IT WORKS!' },
        ...changes.map((text) => ({ ok: true, text })),
      ],
    };
  },
};

export const HARDWARE_CHALLENGES: Challenge[] = [bareBones, repairShop];
