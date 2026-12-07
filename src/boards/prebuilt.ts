/**
 * The prebuilt computer: a complete SS-8 machine, wired like a real motherboard and
 * running a friendly first program. This is what "Prebuilt computer" on the start menu
 * opens.
 */
import { assemble, BoardBuilder, encodeHex, type Board } from '../engine';
import hello from '../programs/hello.asm?raw';
import { pinCell, rail, type PinSpot } from './layout';

/** Rows of the bus backbone under the first row of chips (cell rows). Power runs lower, under the CPU. */
const RAIL_A = 11;
const RAIL_D = 13;
const RAIL_C = 15;
const RAIL_PWR = 19;
/** The second row of chips sits on rows 21–30; its rails run underneath, 22 rows lower. */
const ROW2 = 22;

export function prebuiltComputer(): Board {
  const b = new BoardBuilder('My first computer');
  const program = assemble(hello);
  if (!program.ok)
    throw new Error(
      `hello.asm: ${program.diagnostics.map((d) => `line ${d.line}: ${d.message}`).join('; ')}`,
    );
  const rom = { data: encodeHex(program.image.slice(0, 128)), source: hello };

  // Power, clock and CPU on the left.
  const clock = b.part('clock', 2, 11, { hz: 1000 }, 'Clock');
  const cpu = b.part('cpu', 12, 8, {}, 'CPU');
  const psu = b.part('psu', 2, 22, { capacity: 40 }, 'Power supply');
  b.wire(clock, 'CLK', cpu, 'CLK');

  // Row 1: memory and simple I/O, bottoms on row 9 so their pins reach the rails below.
  const row1: [string, string, number, number, Record<string, unknown>][] = [
    ['rom', 'ROM', 31, 4, rom],
    ['ram', 'RAM', 41, 4, {}],
    ['leds', 'LEDs', 51, 5, {}],
    ['sevenseg', '7-segment', 63, 3, {}],
    ['switches', 'Switches', 73, 5, {}],
    ['keyboard', 'Keyboard', 85, 4, {}],
  ];
  // Row 2: the big screens and the sound chip.
  const row2: [string, string, number, number, Record<string, unknown>][] = [
    ['terminal', 'Terminal', 31, 21, {}],
    ['display', 'Display', 47, 21, {}],
    ['sound', 'Sound chip', 59, 26, {}],
  ];
  const place = (rows: typeof row1) =>
    rows.map(([type, label, x, y, props]) => b.part(type, x, y, props as never, label));
  const top = place(row1);
  const bottom = place(row2);

  const board = b.build();
  const pins = (ids: string[], port: string): PinSpot[] =>
    ids.map((id) => ({ part: id, port, x: pinCell(board, id, port).x }));

  // Rails under row 1. The first junction of each rail drops down to the rails of row 2.
  const linkA = 26;
  const linkD = 27;
  const linkC = 28;
  const linkP = 29;
  const a1 = rail(b, RAIL_A, pins(top, 'A'), [linkA]);
  const d1 = rail(b, RAIL_D, pins(top, 'D'), [linkD]);
  const c1 = rail(b, RAIL_C, pins(top, 'C'), [linkC]);
  const cpuPwr = pinCell(board, cpu, 'PWR').x;
  const clockPwr = pinCell(board, clock, 'PWR').x;
  const psuJoin = 10;
  const p1 = rail(
    b,
    RAIL_PWR,
    [...pins(top, 'PWR'), { part: cpu, port: 'PWR', x: cpuPwr }, { part: clock, port: 'PWR', x: clockPwr }],
    [linkP, psuJoin],
  );
  b.wire(cpu, 'A', a1.get(linkA)!, 'J');
  b.wire(cpu, 'D', d1.get(linkD)!, 'J');
  b.wire(cpu, 'C', c1.get(linkC)!, 'J');
  b.wire(psu, 'PWR', p1.get(psuJoin)!, 'J');

  const a2 = rail(b, RAIL_A + ROW2, pins(bottom, 'A'), [linkA]);
  const d2 = rail(b, RAIL_D + ROW2, pins(bottom, 'D'), [linkD]);
  const c2 = rail(b, RAIL_C + ROW2, pins(bottom, 'C'), [linkC]);
  const p2 = rail(b, RAIL_C + ROW2 + 2, pins(bottom, 'PWR'), [linkP]);
  b.wire(a1.get(linkA)!, 'J', a2.get(linkA)!, 'J');
  b.wire(d1.get(linkD)!, 'J', d2.get(linkD)!, 'J');
  b.wire(c1.get(linkC)!, 'J', c2.get(linkC)!, 'J');
  b.wire(p1.get(linkP)!, 'J', p2.get(linkP)!, 'J');

  b.note(
    2,
    1,
    20,
    5,
    'This is a whole computer! Press RUN to start it. The CPU reads its program from the ROM and talks to every chip over the bus.',
    9,
  );
  b.note(
    2,
    30,
    20,
    6,
    'The bus: address (blue), data (amber) and control (pink) lines, plus power (red). Click any part to inspect it, or drag new parts in from the drawer.',
    12,
  );
  return b.build();
}
