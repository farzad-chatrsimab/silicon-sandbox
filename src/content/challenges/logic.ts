/** Challenges built from gates: XOR from NANDs, a bit of memory, a 4-bit adder. */
import { noteHeight } from '../../boards/layout';
import { BoardBuilder, type Board } from '../../engine';
import {
  bit,
  boot,
  fail,
  lamp,
  needLabelled,
  onlyParts,
  realParts,
  setBit,
  settle,
  type Need,
} from './harness';
import type { Challenge, CheckLine } from './types';

const GATES = ['and', 'or', 'not', 'nand', 'nor', 'xor'];
/** Inputs and outputs are always allowed: they don't compute anything. */
const IO_PARTS = ['toggle', 'button', 'lamp', 'constant', 'hexdigit'];
const SWITCHES = ['toggle', 'button'];

/** The challenge's note across the top; returns the first free row under it. */
function header(b: BoardBuilder, text: string, w = 38): number {
  const h = noteHeight(text, w);
  b.note(2, 1, w, h, text, 9);
  return h + 3;
}

function board(name: string, text: string, w: number, build: (b: BoardBuilder, top: number) => void): Board {
  const b = new BoardBuilder(name);
  build(b, header(b, text, w));
  return b.build();
}

// ------------------------------------------------------------------ XOR from NANDs

const xorFromNand: Challenge = {
  id: 'xor-from-nand',
  title: 'XOR from NANDs',
  kind: 'logic',
  difficulty: 1,
  goal: 'Light Y when exactly one of A and B is on, using nothing but NAND gates.',
  rules: `Build an XOR gate out of NAND gates. Y must be 1 when A and B are different, and 0 when they are the same.

- Only **NAND gates** may do the thinking. Wires, junctions and constants are fine, and so are chips you make from NANDs.
- Keep the switches **A** and **B** and the lamp **Y**: the checker flips the switches and watches the lamp.
- **Score:** how many NAND gates you used (counting the ones inside your chips). Fewer is better.`,
  hints: [
    'Start with one NAND of A and B. Its output is 0 only when both are on.',
    'NAND that first output with A in a second gate, and with B in a third.',
    'A fourth NAND of the second and third outputs is XOR: four gates in all.',
  ],
  related: ['gate-nand', 'gate-xor', 'nand-universal'],
  score: { one: 'NAND gate', many: 'NAND gates', what: 'NAND gates, including those inside your chips' },
  par: 4,
  starter: () =>
    board(
      'XOR from NANDs',
      'XOR from NANDs: make Y light up when exactly one of A and B is on, using only NAND gates (Logic parts, in the drawer). Then press Check.',
      38,
      (b, y) => {
        b.part('toggle', 2, y + 2, {}, 'A');
        b.part('toggle', 2, y + 10, {}, 'B');
        b.part('lamp', 36, y + 6, {}, 'Y');
      },
    ),
  check(b) {
    const io = needLabelled(b, [
      { label: 'A', types: SWITCHES, what: 'switch' },
      { label: 'B', types: SWITCHES, what: 'switch' },
      { label: 'Y', types: ['lamp'], what: 'lamp' },
    ]);
    onlyParts(b, ['nand', ...IO_PARTS], 'Only NAND gates may do the thinking here.');
    const gates = realParts(b, ['nand']).length;
    if (!gates) fail('Add some NAND gates between the switches and the lamp.');
    const m = boot(b);
    settle(m);
    const lines: CheckLine[] = [];
    for (const [a, c] of [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ] as const) {
      setBit(m, io.A!, a);
      setBit(m, io.B!, c);
      settle(m);
      const y = lamp(m, io.Y!.id);
      const want = a ^ c;
      lines.push({
        ok: y === want,
        text: `A = ${a}, B = ${c}: Y shows ${bit(y)}${y === want ? '' : `, but should show ${want}`}`,
      });
    }
    const wrong = lines.find((l) => !l.ok);
    if (wrong) fail(`Not yet. With ${wrong.text.replace(': Y shows', ', Y shows')}.`, lines);
    return { ok: true, score: gates, message: 'That is XOR, made only of NANDs.', lines };
  },
};

// ------------------------------------------------------------------ one bit of memory

/** What the checker does, step by step, and what Q must show after each. */
const MEMORY_STEPS: { d?: number; store?: boolean; want: number; does: string }[] = [
  { d: 1, store: true, want: 1, does: 'D on, then press STORE' },
  { d: 0, want: 1, does: 'D off, without pressing STORE' },
  { store: true, want: 0, does: 'Press STORE' },
  { d: 1, want: 0, does: 'D on, without pressing STORE' },
  { store: true, want: 1, does: 'Press STORE again' },
  { d: 0, want: 1, does: 'D off again' },
];

const memoryBit: Challenge = {
  id: 'memory-bit',
  title: 'One bit of memory',
  kind: 'logic',
  difficulty: 2,
  goal: 'Make Q remember D whenever STORE is pressed, built from plain gates.',
  rules: `Make a circuit that remembers one bit. While you hold **STORE**, Q takes the value of the switch **D**. Let go, and Q keeps that value however D changes, until STORE is pressed again.

- Use any gates (AND, OR, NOT, NAND, NOR, XOR), but **no flip-flops, latches, registers or counters**: the point is to build memory yourself.
- Keep **D**, **STORE** and the lamp **Q**. The checker stores a 1, then a 0, then a 1, changing D in between.
- **Score:** how many gates you used. Fewer is better.`,
  hints: [
    'Memory comes from a loop: a gate whose output feeds back, through other gates, into its own input.',
    'Two NAND (or NOR) gates wired in a cross, each feeding the other, hold a bit: that is an SR latch. Then you need a way for D and STORE to set or reset it.',
    'NAND D with STORE to get "set", then NAND that with STORE again to get "reset". Feed them to a cross-coupled pair of NANDs: four NAND gates.',
  ],
  related: ['memory-cells', 'flip-flop', 'gate-nand', 'gate-nor'],
  score: { one: 'gate', many: 'gates', what: 'logic gates of any kind, including those inside your chips' },
  par: 4,
  starter: () =>
    board(
      'One bit of memory',
      'One bit of memory: while STORE is held, Q takes the value of D, and keeps it after you let go, whatever D does next. Gates only: no flip-flops or latches.',
      38,
      (b, y) => {
        b.part('toggle', 2, y + 2, {}, 'D');
        b.part('button', 2, y + 10, {}, 'STORE');
        b.part('lamp', 36, y + 6, { color: 9 }, 'Q');
      },
    ),
  check(b) {
    const io = needLabelled(b, [
      { label: 'D', types: SWITCHES, what: 'switch' },
      { label: 'STORE', types: SWITCHES, what: 'button' },
      { label: 'Q', types: ['lamp'], what: 'lamp' },
    ]);
    onlyParts(
      b,
      [...GATES, ...IO_PARTS],
      'Plain gates only: no flip-flops, latches or other parts with memory.',
    );
    const gates = realParts(b, GATES).length;
    if (!gates) fail('Add some gates: memory needs a loop of gates feeding each other.');
    const m = boot(b);
    setBit(m, io.STORE!, 0);
    settle(m);
    const lines: CheckLine[] = [];
    for (const s of MEMORY_STEPS) {
      if (s.d !== undefined) {
        setBit(m, io.D!, s.d);
        settle(m);
      }
      if (s.store) {
        setBit(m, io.STORE!, 1);
        settle(m);
        setBit(m, io.STORE!, 0);
        settle(m);
      }
      const q = lamp(m, io.Q!.id);
      const ok = q === s.want;
      lines.push({ ok, text: `${s.does}: Q shows ${bit(q)}${ok ? '' : `, should be ${s.want}`}` });
      if (!ok) {
        const why =
          q < 0 ? ' The lamp can’t tell (a wire is floating or fighting): is every gate input wired?' : '';
        fail(`Not yet. After “${s.does}”, Q shows ${bit(q)} but should be ${s.want}.${why}`, lines);
      }
    }
    return { ok: true, score: gates, message: 'It remembers! A bit of memory made from plain gates.', lines };
  },
};

// ------------------------------------------------------------------ 4-bit adder

const ADDER_IO: Need[] = [
  ...[0, 1, 2, 3].flatMap((i) => [
    { label: `A${i}`, types: SWITCHES, what: 'switch' },
    { label: `B${i}`, types: SWITCHES, what: 'switch' },
  ]),
  ...[0, 1, 2, 3].map((i) => ({ label: `S${i}`, types: ['lamp'], what: 'lamp' })),
  { label: 'C', types: ['lamp'], what: 'lamp' },
];

const nandAdder: Challenge = {
  id: 'nand-adder',
  title: '4-bit adder from NANDs',
  kind: 'logic',
  difficulty: 3,
  goal: 'Add two 4-bit numbers using only NAND gates.',
  rules: `A0–A3 and B0–B3 are two 4-bit numbers (A0 and B0 are the 1s bits). Make the lamps **S0–S3** show their sum, with **C** lit when it carries past 15.

- Only **NAND gates** may do the thinking. Making a chip (say, a full adder from NANDs) and using it four times is a great idea: what's inside chips counts too.
- The checker tries **all 256** pairs of numbers.
- **Score:** how many NAND gates you used, counting inside chips. Fewer is better.`,
  hints: [
    'Add one column at a time, like on paper: each column adds an A bit, a B bit and the carry from the column before.',
    'The sum bit of a column is A XOR B XOR carry-in. You already know XOR from four NANDs: see the XOR challenge.',
    'Build a full adder from 9 NANDs (two XORs share gates, and the carry-out comes almost for free), make it a chip, and chain four. The first column has no carry-in: a 5-NAND half adder does it.',
  ],
  related: ['binary-addition', 'adder', 'nand-universal', 'custom-chips'],
  score: { one: 'NAND gate', many: 'NAND gates', what: 'NAND gates, including those inside your chips' },
  par: 32,
  starter: () =>
    board(
      '4-bit adder from NANDs',
      'Adder from NANDs: A3–A0 and B3–B0 are two numbers (A0 is the 1s bit). Make S3–S0 show their sum, and C light up when it carries past 15. Only NAND gates! Tip: make a chip for one column and use it four times.',
      44,
      (b, y) => {
        for (let i = 0; i < 4; i++) {
          const top = y + 2 + i * 12;
          b.part('toggle', 2, top, {}, `A${i}`);
          b.part('toggle', 2, top + 4, {}, `B${i}`);
          b.part('lamp', 70, top + 2, {}, `S${i}`);
        }
        b.part('lamp', 70, y + 2 + 4 * 12, { color: 9 }, 'C');
      },
    ),
  check(b) {
    const io = needLabelled(b, ADDER_IO);
    onlyParts(b, ['nand', ...IO_PARTS], 'Only NAND gates may do the thinking here.');
    const gates = realParts(b, ['nand']).length;
    if (!gates) fail('Add NAND gates between the switches and the lamps.');
    const m = boot(b);
    settle(m);
    const show = (bits: number[]) => bits.map(bit).join('');
    let right = 0;
    for (let a = 0; a < 16; a++) {
      for (let c = 0; c < 16; c++) {
        for (let i = 0; i < 4; i++) {
          setBit(m, io[`A${i}`]!, (a >> i) & 1);
          setBit(m, io[`B${i}`]!, (c >> i) & 1);
        }
        settle(m);
        const sum = a + c;
        // C S3 S2 S1 S0, most significant first, as you would write the number.
        const got = [lamp(m, io.C!.id), ...[3, 2, 1, 0].map((i) => lamp(m, io[`S${i}`]!.id))];
        const want = [4, 3, 2, 1, 0].map((i) => (sum >> i) & 1);
        if (got.some((v, i) => v !== want[i])) {
          const value = got.every((v) => v >= 0) ? ` (${got.reduce((n, v) => n * 2 + v, 0)})` : '';
          fail(
            `${a} + ${c} = ${sum}. In binary that is C S3 S2 S1 S0 = ${show(want)}, but your lamps show ${show(got)}${value}.`,
            [
              ...(right ? [{ ok: true, text: `${right} sums right before this one` }] : []),
              { ok: false, text: `${a} + ${c}: lamps show ${show(got)}, should be ${show(want)}` },
            ],
          );
        }
        right++;
      }
    }
    return {
      ok: true,
      score: gates,
      message: 'All 256 sums are right: a 4-bit adder made of nothing but NANDs.',
      lines: [{ ok: true, text: 'All 256 sums of two 4-bit numbers are right' }],
    };
  },
};

export const LOGIC_CHALLENGES: Challenge[] = [xorFromNand, memoryBit, nandAdder];
