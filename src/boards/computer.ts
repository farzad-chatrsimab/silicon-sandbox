/**
 * Build bus computers in code, laid out like the prebuilt one: clock, CPU and power supply
 * on the left, a row of chips (and optionally a second row) with the address, data,
 * control and power rails running underneath, the way a real motherboard routes its bus.
 *
 * Starter scenarios, Field Guide "Try it" setups and challenge checks all use it, so every
 * computer the app hands you is wired the same readable way.
 */
import { assemble, BoardBuilder, encodeHex, partSize, type Board, type Props } from '../engine';
import { pinCell, rail, type PinSpot } from './layout';

export interface DeviceSpec {
  type: string;
  label?: string;
  props?: Props;
}

export interface ComputerSpec {
  /** Clock frequency (Hz). */
  hz?: number;
  cpu?: Props;
  psu?: Props;
  /** Assembly for the first ROM on the board (unless its props already hold data). */
  program?: string;
  /** Chips on the first row, left to right. */
  row1: DeviceSpec[];
  /** Chips on an optional second row (big screens, sound). */
  row2?: DeviceSpec[];
  /** Leave the clock out (to break the computer on purpose). */
  noClock?: boolean;
  /** Leave out the wire from the clock to the CPU. */
  unwiredClock?: boolean;
}

export interface ComputerIds {
  cpu: string;
  clock: string | null;
  psu: string;
  /** Chips in the order given: row 1, then row 2. */
  devices: string[];
  /** Rail junctions by name, to wire more things to the bus. */
  rails: { a: Map<number, string>; d: Map<number, string>; c: Map<number, string>; p: Map<number, string> };
  /** The area the computer covers, in cells (relative to the board). */
  bounds: { x: number; y: number; w: number; h: number };
}

// Rows of the bus rails under the first row of chips, as in the prebuilt computer: the
// CPU's ADDR, DATA and CTRL pins sit exactly on rows 11, 13 and 15.
const RAIL_A = 11;
const RAIL_D = 13;
const RAIL_C = 15;
const RAIL_PWR = 19;
/** The second row sits 22 rows lower, with its own rails. */
const ROW2 = 22;
const FIRST_X = 31;
const GAP = 2;
/** Columns where the rails of row 1 drop down to row 2 (and the CPU joins them). */
const LINK_A = 26;
const LINK_D = 27;
const LINK_C = 28;
const LINK_P = 29;
const PSU_JOIN = 10;

/** Assemble a program, throwing a readable error (programs in the app's own content must assemble). */
export function romProps(source: string, size = 128): Props {
  const r = assemble(source);
  if (!r.ok) throw new Error(r.diagnostics.map((d) => `line ${d.line}: ${d.message}`).join('; '));
  return { data: encodeHex(r.image.slice(0, size)), source };
}

/**
 * Add a computer to `b`, with its top-left corner at (`x`, `y`). Several computers can
 * share one board: each gets its own rails.
 */
export function addComputer(b: BoardBuilder, spec: ComputerSpec, x = 0, y = 0): ComputerIds {
  const clock = spec.noClock ? null : b.part('clock', x + 2, y + 11, { hz: spec.hz ?? 1000 }, 'Clock');
  const cpu = b.part('cpu', x + 12, y + 8, { ...spec.cpu }, 'CPU');
  const psu = b.part('psu', x + 2, y + 22, { capacity: 40, ...spec.psu }, 'Power supply');
  if (clock && !spec.unwiredClock) b.wire(clock, 'CLK', cpu, 'CLK');

  let romDone = false;
  const place = (row: DeviceSpec[], bottom: number): string[] => {
    let cx = x + FIRST_X;
    return row.map((d) => {
      let props = { ...d.props };
      if (d.type === 'rom' && !romDone && spec.program && props.data === undefined) {
        props = { ...props, ...romProps(spec.program, typeof props.size === 'number' ? props.size : 128) };
      }
      if (d.type === 'rom') romDone = true;
      const size = partSize({ type: d.type, props }, []);
      const id = b.part(d.type, cx, y + bottom - size.h, props, d.label);
      cx += size.w + GAP;
      return id;
    });
  };
  const top = place(spec.row1, 10);
  const bottom = spec.row2?.length ? place(spec.row2, 10 + ROW2 - 1) : [];

  // Pins can only be found once the parts exist.
  const board = b.build();
  const pins = (ids: string[], port: string): PinSpot[] =>
    ids.map((id) => ({ part: id, port, x: pinCell(board, id, port).x }));

  const a = rail(b, y + RAIL_A, pins(top, 'A'), [x + LINK_A]);
  const d = rail(b, y + RAIL_D, pins(top, 'D'), [x + LINK_D]);
  const c = rail(b, y + RAIL_C, pins(top, 'C'), [x + LINK_C]);
  const powered: PinSpot[] = [
    ...pins(top, 'PWR'),
    { part: cpu, port: 'PWR', x: pinCell(board, cpu, 'PWR').x },
  ];
  if (clock) powered.push({ part: clock, port: 'PWR', x: pinCell(board, clock, 'PWR').x });
  const p = rail(b, y + RAIL_PWR, powered, [x + LINK_P, x + PSU_JOIN]);
  b.wire(cpu, 'A', a.get(x + LINK_A)!, 'J');
  b.wire(cpu, 'D', d.get(x + LINK_D)!, 'J');
  b.wire(cpu, 'C', c.get(x + LINK_C)!, 'J');
  b.wire(psu, 'PWR', p.get(x + PSU_JOIN)!, 'J');

  if (bottom.length) {
    const a2 = rail(b, y + RAIL_A + ROW2, pins(bottom, 'A'), [x + LINK_A]);
    const d2 = rail(b, y + RAIL_D + ROW2, pins(bottom, 'D'), [x + LINK_D]);
    const c2 = rail(b, y + RAIL_C + ROW2, pins(bottom, 'C'), [x + LINK_C]);
    const p2 = rail(b, y + RAIL_C + ROW2 + 2, pins(bottom, 'PWR'), [x + LINK_P]);
    b.wire(a.get(x + LINK_A)!, 'J', a2.get(x + LINK_A)!, 'J');
    b.wire(d.get(x + LINK_D)!, 'J', d2.get(x + LINK_D)!, 'J');
    b.wire(c.get(x + LINK_C)!, 'J', c2.get(x + LINK_C)!, 'J');
    b.wire(p.get(x + LINK_P)!, 'J', p2.get(x + LINK_P)!, 'J');
  }

  // How far the computer reaches, for placing notes and neighbours.
  const all = b.build();
  const mine = new Set([cpu, psu, ...(clock ? [clock] : []), ...top, ...bottom]);
  let right = x + 30;
  for (const part of all.parts) {
    if (!mine.has(part.id)) continue;
    right = Math.max(right, part.x + partSize(part, []).w);
  }
  const h = bottom.length ? RAIL_C + ROW2 + 3 : 26;
  return {
    cpu,
    clock,
    psu,
    devices: [...top, ...bottom],
    rails: { a, d, c, p },
    bounds: { x, y, w: right - x + 2, h },
  };
}

/** A whole board holding one computer (and optional notes added by `extra`). */
export function computerBoard(
  name: string,
  spec: ComputerSpec,
  extra?: (b: BoardBuilder, ids: ComputerIds) => void,
): Board {
  const b = new BoardBuilder(name);
  const ids = addComputer(b, spec);
  extra?.(b, ids);
  return b.build();
}
