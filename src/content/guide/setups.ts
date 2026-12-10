/**
 * "Try it" setups for the Field Guide: small circuits built at (0, 0), each with a note
 * saying what to do. The sandbox pastes them next to whatever is already on the board.
 */
import {
  addComputer,
  romProps,
  type ComputerIds,
  type ComputerSpec,
  type DeviceSpec,
} from '../../boards/computer';
import { noteHeight, pinCell, rail, type PinSpot } from '../../boards/layout';
import { partSize, type BoardBuilder, type ChipDef } from '../../engine';
import type { TryIt } from './types';

/** A sticky note, sized to its text. */
export function note(b: BoardBuilder, x: number, y: number, w: number, text: string, color = 9): void {
  b.note(x, y, w, noteHeight(text, w), text, color);
}

/** Any setup: a label, the parts, and where the note goes. */
export function setup(
  label: string,
  text: string,
  build: (b: BoardBuilder) => { x: number; y: number; w?: number },
): TryIt {
  return {
    label,
    build(b) {
      const at = build(b);
      note(b, at.x, at.y, at.w ?? 24, text);
    },
  };
}

// ------------------------------------------------------------------ logic

export type GateType = 'and' | 'or' | 'not' | 'nand' | 'nor' | 'xor';

const GATE_LABELS: Record<GateType, string> = {
  and: 'two switches, an AND gate and a lamp',
  or: 'two switches, an OR gate and a lamp',
  not: 'a switch, a NOT gate and a lamp',
  nand: 'two switches, a NAND gate and a lamp',
  nor: 'two switches, a NOR gate and a lamp',
  xor: 'two switches, an XOR gate and a lamp',
};

/** One gate, with a switch on each input and a lamp on the output. */
export function gateTry(type: GateType, text: string): TryIt {
  return setup(GATE_LABELS[type], text, (b) => {
    const a = b.part('toggle', 0, 0, {}, 'A');
    const g = b.part(type, 6, 0);
    const lamp = b.part('lamp', 13, type === 'not' ? 0 : 1, { color: 9 }, 'Y');
    b.wire(a, 'Y', g, 'A');
    if (type !== 'not') {
      const bb = b.part('toggle', 0, 4, {}, 'B');
      b.wire(bb, 'Y', g, 'B');
    }
    b.wire(g, 'Y', lamp, 'A');
    return { x: 0, y: 8, w: 22 };
  });
}

/** Two switches feeding every kind of gate at once. */
export function allGatesTry(text: string): TryIt {
  return setup('two switches and all six gates', text, (b) => {
    const a = b.part('toggle', 0, 9, {}, 'A');
    const bb = b.part('toggle', 0, 17, {}, 'B');
    const kinds: GateType[] = ['and', 'or', 'xor', 'nand', 'nor', 'not'];
    kinds.forEach((k, i) => {
      const g = b.part(k, 10, i * 5);
      const lamp = b.part('lamp', 18, i * 5 + (k === 'not' ? 0 : 1), { color: 9 }, k.toUpperCase());
      b.wire(a, 'Y', g, 'A');
      if (k !== 'not') b.wire(bb, 'Y', g, 'B');
      b.wire(g, 'Y', lamp, 'A');
    });
    return { x: 26, y: 0, w: 22 };
  });
}

/** Four switches joined into a 4-bit bus: a hex digit shows the number they make. */
export function bitsTry(text: string): TryIt {
  return setup('four switches and a hex digit', text, (b) => {
    const join = b.part('splitter', 10, 0, { width: 4, mode: 'join' });
    const digit = b.part('hexdigit', 16, 0, { width: 4 }, 'Number');
    for (let i = 0; i < 4; i++) {
      const t = b.part('toggle', 0, i * 3, {}, `${1 << i}s`);
      b.wire(t, 'Y', join, `B${i}`);
    }
    b.wire(join, 'BUS', digit, 'A');
    return { x: 0, y: 13, w: 24 };
  });
}

/** A D flip-flop clocked by a button, and an SR latch with set and reset buttons. */
export function flipFlopTry(text: string): TryIt {
  return setup('a D flip-flop, an SR latch, switches and buttons', text, (b) => {
    const d = b.part('toggle', 0, 0, {}, 'D');
    const clk = b.part('button', 0, 4, {}, 'CLK');
    const ff = b.part('dff', 7, 0, {}, 'D flip-flop');
    const q = b.part('lamp', 15, 0, { color: 9 }, 'Q');
    b.wire(d, 'Y', ff, 'D');
    b.wire(clk, 'Y', ff, 'CLK');
    b.wire(ff, 'Q', q, 'A');
    const s = b.part('button', 0, 10, {}, 'SET');
    const r = b.part('button', 0, 14, {}, 'RESET');
    const sr = b.part('srlatch', 7, 10, {}, 'SR latch');
    const q2 = b.part('lamp', 15, 10, { color: 9 }, 'Q');
    b.wire(s, 'Y', sr, 'S');
    b.wire(r, 'Y', sr, 'R');
    b.wire(sr, 'Q', q2, 'A');
    return { x: 20, y: 0, w: 24 };
  });
}

/** An 8-bit register loading a fixed value when you press its clock button. */
export function registerTry(text: string): TryIt {
  return setup('a register, a value, a clock button and a display', text, (b) => {
    const value = b.part('constant', 0, 0, { width: 8, value: 0x2a }, 'Value');
    const load = b.part('toggle', 0, 4, { on: true }, 'LD');
    const clk = b.part('button', 0, 8, {}, 'CLK');
    const reg = b.part('register', 8, 1, { width: 8 }, 'Register');
    const shown = b.part('hexdigit', 18, 2, { width: 8 }, 'Q');
    b.wire(value, 'Y', reg, 'D');
    b.wire(load, 'Y', reg, 'LD');
    b.wire(clk, 'Y', reg, 'CLK');
    b.wire(reg, 'Q', shown, 'A');
    return { x: 0, y: 12, w: 26 };
  });
}

export function muxTry(text: string): TryIt {
  return setup('a multiplexer with two inputs and a selector', text, (b) => {
    const d0 = b.part('toggle', 0, 0, {}, 'D0');
    const d1 = b.part('toggle', 0, 4, { on: true }, 'D1');
    const sel = b.part('toggle', 0, 9, {}, 'SEL');
    const mux = b.part('mux', 7, 0);
    const y = b.part('lamp', 14, 1, { color: 9 }, 'Y');
    b.wire(d0, 'Y', mux, 'D0');
    b.wire(d1, 'Y', mux, 'D1');
    b.wire(sel, 'Y', mux, 'SEL');
    b.wire(mux, 'Y', y, 'A');
    return { x: 0, y: 13, w: 22 };
  });
}

export function decoderTry(text: string): TryIt {
  return setup('a decoder with two switches and four lamps', text, (b) => {
    const join = b.part('splitter', 6, 0, { width: 2, mode: 'join' });
    const dec = b.part('decoder', 11, 0, { bits: 2 });
    for (let i = 0; i < 2; i++) {
      const t = b.part('toggle', 0, i * 3, {}, `A${i}`);
      b.wire(t, 'Y', join, `B${i}`);
    }
    b.wire(join, 'BUS', dec, 'A');
    for (let i = 0; i < 4; i++) {
      const lamp = b.part('lamp', 19, i * 3, { color: 12 }, `Y${i}`);
      b.wire(dec, `Y${i}`, lamp, 'A');
    }
    return { x: 0, y: 13, w: 24 };
  });
}

export function adderTry(text: string): TryIt {
  return setup('an adder block with switches and lamps', text, (b) => {
    const a = b.part('toggle', 0, 0, {}, 'A');
    const bb = b.part('toggle', 0, 4, {}, 'B');
    const ci = b.part('toggle', 3, -5, {}, 'Carry in');
    const add = b.part('adder', 7, 0, { width: 1 });
    const s = b.part('lamp', 15, 1, { color: 9 }, 'Sum');
    const co = b.part('lamp', 15, 7, { color: 11 }, 'Carry out');
    b.wire(a, 'Y', add, 'A');
    b.wire(bb, 'Y', add, 'B');
    b.wire(ci, 'Y', add, 'CI');
    b.wire(add, 'S', s, 'A');
    b.wire(add, 'CO', co, 'A');
    return { x: 0, y: 11, w: 24 };
  });
}

/** A powered clock driving a 4-bit counter (the counter and splitter setups share it). */
function clockedCounter(b: BoardBuilder, hz: number): string {
  const psu = b.part('psu', 0, 7, { capacity: 12 }, 'Power');
  const clock = b.part('clock', 0, 0, { hz }, 'Clock');
  const counter = b.part('counter', 10, 0, { width: 4 }, 'Counter');
  b.wire(psu, 'PWR', clock, 'PWR');
  b.wire(clock, 'CLK', counter, 'CLK');
  return counter;
}

/** A clock, a counter and a hex digit: the clock's ticks, counted. */
export function counterTry(text: string, hz = 2): TryIt {
  return setup('a clock, a counter and a hex digit', text, (b) => {
    const counter = clockedCounter(b, hz);
    const digit = b.part('hexdigit', 20, 0, { width: 4 }, 'Count');
    b.wire(counter, 'Q', digit, 'A');
    return { x: 0, y: 13, w: 26 };
  });
}

export function splitterTry(text: string): TryIt {
  return setup('a counter split into four lamps', text, (b) => {
    const counter = clockedCounter(b, 2);
    const split = b.part('splitter', 20, 0, { width: 4, mode: 'split' });
    b.wire(counter, 'Q', split, 'BUS');
    for (let i = 0; i < 4; i++) {
      const lamp = b.part('lamp', 27, i * 3, { color: 12 }, `bit ${i}`);
      b.wire(split, `B${i}`, lamp, 'A');
    }
    return { x: 0, y: 13, w: 28 };
  });
}

/** One switch fanned out to three lamps through a junction. */
export function wiresTry(text: string): TryIt {
  return setup('a switch, a junction and three lamps', text, (b) => {
    const t = b.part('toggle', 0, 3, {}, 'Switch');
    const j = b.part('junction', 7, 4);
    b.wire(t, 'Y', j, 'J');
    for (let i = 0; i < 3; i++) {
      const lamp = b.part('lamp', 12, i * 4, { color: 9 });
      b.wire(j, 'J', lamp, 'A');
    }
    return { x: 0, y: 13, w: 22 };
  });
}

/** Two switches driving one wire: the recipe for a short circuit. */
export function shortTry(text: string): TryIt {
  return setup('two switches fighting over one lamp', text, (b) => {
    const a = b.part('toggle', 0, 0, { on: true }, 'Switch 1');
    const c = b.part('toggle', 0, 5, {}, 'Switch 2');
    const j = b.part('junction', 8, 3);
    const lamp = b.part('lamp', 12, 2, { color: 11 }, 'Lamp');
    b.wire(a, 'Y', j, 'J');
    b.wire(c, 'Y', j, 'J');
    b.wire(j, 'J', lamp, 'A');
    return { x: 0, y: 9, w: 22 };
  });
}

/** A chain of NOT gates: a change ripples through them one gate delay at a time. */
export function delayTry(text: string): TryIt {
  return setup('a switch, a chain of NOT gates and a lamp', text, (b) => {
    const t = b.part('toggle', 0, 0, {}, 'In');
    let prev = t;
    for (let i = 0; i < 6; i++) {
      const g = b.part('not', 5 + i * 6, 0);
      b.wire(prev, 'Y', g, 'A');
      prev = g;
    }
    const lamp = b.part('lamp', 42, 0, { color: 9 }, 'Out');
    b.wire(prev, 'Y', lamp, 'A');
    return { x: 0, y: 4, w: 30 };
  });
}

/** A NOT gate whose output feeds its own input. */
export function oscillatorTry(text: string): TryIt {
  return setup('a NOT gate wired to itself', text, (b) => {
    const g = b.part('not', 2, 0);
    const lamp = b.part('lamp', 10, 0, { color: 11 }, 'Y');
    b.wire(g, 'Y', lamp, 'A');
    b.wire(g, 'Y', g, 'A', [
      [8, 1],
      [8, 3],
      [0, 3],
      [0, 1],
    ]);
    return { x: 0, y: 5, w: 22 };
  });
}

/** NOT, AND and OR built only from NAND gates. */
export function nandTry(text: string): TryIt {
  return setup('NOT, AND and OR made only of NAND gates', text, (b) => {
    const a = b.part('toggle', 0, 1, {}, 'A');
    const bb = b.part('toggle', 0, 9, {}, 'B');
    // NOT A = A NAND A
    const not = b.part('nand', 8, 0, {}, 'NOT');
    b.wire(a, 'Y', not, 'A');
    b.wire(a, 'Y', not, 'B');
    b.wire(not, 'Y', b.part('lamp', 15, 1, { color: 9 }, 'NOT A'), 'A');
    // A AND B = NOT (A NAND B)
    const n1 = b.part('nand', 8, 6);
    const n2 = b.part('nand', 15, 6, {}, 'AND');
    b.wire(a, 'Y', n1, 'A');
    b.wire(bb, 'Y', n1, 'B');
    b.wire(n1, 'Y', n2, 'A');
    b.wire(n1, 'Y', n2, 'B');
    b.wire(n2, 'Y', b.part('lamp', 22, 7, { color: 9 }, 'A AND B'), 'A');
    // A OR B = (NOT A) NAND (NOT B)
    const na = b.part('nand', 8, 12);
    const nb = b.part('nand', 8, 18);
    const or = b.part('nand', 15, 15, {}, 'OR');
    b.wire(a, 'Y', na, 'A');
    b.wire(a, 'Y', na, 'B');
    b.wire(bb, 'Y', nb, 'A');
    b.wire(bb, 'Y', nb, 'B');
    b.wire(na, 'Y', or, 'A');
    b.wire(nb, 'Y', or, 'B');
    b.wire(or, 'Y', b.part('lamp', 22, 16, { color: 9 }, 'A OR B'), 'A');
    return { x: 28, y: 0, w: 24 };
  });
}

/** A custom chip (a half adder) with switches and lamps. */
export function chipTry(text: string, def: ChipDef): TryIt {
  return setup('a half adder chip with switches and lamps', text, (b) => {
    b.chip(def);
    const a = b.part('toggle', 0, 0, {}, 'A');
    const bb = b.part('toggle', 0, 4, {}, 'B');
    const chip = b.part('chip', 7, 0, { def: def.id }, def.name);
    const s = b.part('lamp', 15, 0, { color: 9 }, 'Sum');
    const c = b.part('lamp', 15, 4, { color: 11 }, 'Carry');
    b.wire(a, 'Y', chip, 'A');
    b.wire(bb, 'Y', chip, 'B');
    b.wire(chip, 'S', s, 'A');
    b.wire(chip, 'C', c, 'A');
    return { x: 0, y: 8, w: 24 };
  });
}

// ------------------------------------------------------------------ computers

/** A small computer (clock, CPU, power and the chips listed) with the note under it. */
export function computerTry(
  label: string,
  text: string,
  spec: ComputerSpec,
  extra?: (b: BoardBuilder, ids: ComputerIds) => void,
): TryIt {
  return {
    label,
    build(b) {
      const ids = addComputer(b, spec, 0, 0);
      extra?.(b, ids);
      note(b, 2, ids.bounds.h + 1, 30, text);
    },
  };
}

/** A computer for trying instructions: ROM, RAM, LEDs, a display, and any extra chips. */
export function instructionTry(text: string, program: string, hz = 4, extra: DeviceSpec[] = []): TryIt {
  return computerTry('a small computer running a short program', text, {
    hz,
    program,
    row1: [
      { type: 'rom' },
      { type: 'ram' },
      ...extra,
      { type: 'leds', label: 'LEDs' },
      { type: 'sevenseg', label: 'Display', props: { mode: 'dec' } },
    ],
  });
}

/**
 * A computer whose ROM and RAM sit behind a cache, on a second (slow) bus with its own
 * power supply. The CPU's bus reaches the cache; the cache reaches the memory.
 */
export function cacheTry(text: string, program: string, waits = 3): TryIt {
  return {
    label: 'a computer with slow memory behind a cache',
    build(b) {
      const ids = addComputer(b, {
        hz: 1000,
        row1: [
          { type: 'cache', label: 'Cache' },
          { type: 'leds', label: 'LEDs' },
        ],
      });
      const cache = ids.devices[0]!;
      const at = b.build().parts.find((p) => p.id === cache)!;
      const top = at.y;
      const bottom = top - 8;
      const size = partSize({ type: 'rom', props: {} }, []);
      const rom = b.part('rom', at.x, bottom - size.h, { ...romProps(program), waits }, 'Slow ROM');
      const ram = b.part('ram', at.x + size.w + 2, bottom - size.h, { waits }, 'Slow RAM');
      const psu = b.part('psu', at.x - 10, bottom - 4, { capacity: 12 }, 'Memory power');
      const board = b.build();
      const spot = (id: string, port: string): PinSpot => ({ part: id, port, x: pinCell(board, id, port).x });
      rail(b, top - 6, [spot(rom, 'A'), spot(ram, 'A'), spot(cache, 'A2')], []);
      rail(b, top - 4, [spot(rom, 'D'), spot(ram, 'D'), spot(cache, 'D2')], []);
      rail(b, top - 2, [spot(rom, 'C'), spot(ram, 'C'), spot(cache, 'C2')], []);
      const psuX = pinCell(board, psu, 'PWR').x;
      const power = rail(b, bottom + 1, [spot(rom, 'PWR'), spot(ram, 'PWR')], [psuX]);
      b.wire(psu, 'PWR', power.get(psuX)!, 'J');
      note(b, 2, ids.bounds.h + 1, 30, text);
    },
  };
}
