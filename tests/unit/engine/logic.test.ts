import { describe, expect, it } from 'vitest';
import { BoardBuilder, createMachine, type Machine } from '../../../src/engine';
import type { LogicPart } from '../../../src/engine/logic/components';
import { codes } from './helpers';

const state = (m: Machine, id: string) => (m.part(id) as LogicPart).state;

function gateTable(type: string): number[] {
  const b = new BoardBuilder();
  const a = b.part('toggle', 0, 0);
  const c = b.part('toggle', 0, 4);
  const g = b.part(type, 5, 0);
  const lamp = b.part('lamp', 12, 1);
  b.wire(a, 'Y', g, 'A');
  b.wire(c, 'Y', g, 'B');
  b.wire(g, 'Y', lamp, 'A');
  const m = createMachine(b.build());
  const out: number[] = [];
  for (const [x, y] of [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
  ]) {
    m.setProps(a, { on: !!x });
    m.setProps(c, { on: !!y });
    m.runFor(50);
    out.push(state(m, lamp));
  }
  return out;
}

describe('logic gates', () => {
  it('follow their truth tables', () => {
    expect(gateTable('and')).toEqual([0, 0, 0, 1]);
    expect(gateTable('or')).toEqual([0, 1, 1, 1]);
    expect(gateTable('nand')).toEqual([1, 1, 1, 0]);
    expect(gateTable('nor')).toEqual([1, 0, 0, 0]);
    expect(gateTable('xor')).toEqual([0, 1, 1, 0]);
  });

  it('take a gate delay to react', () => {
    const b = new BoardBuilder();
    const t = b.part('toggle', 0, 0);
    const n1 = b.part('not', 4, 0);
    const n2 = b.part('not', 9, 0);
    const lamp = b.part('lamp', 14, 0);
    b.wire(t, 'Y', n1, 'A');
    b.wire(n1, 'Y', n2, 'A');
    b.wire(n2, 'Y', lamp, 'A');
    const m = createMachine(b.build());
    m.runFor(50);
    expect(state(m, lamp)).toBe(0);
    m.setProps(t, { on: true });
    m.runFor(3); // the toggle has switched, but the change is still inside the gates
    expect(state(m, lamp)).toBe(0);
    m.runFor(10);
    expect(state(m, lamp)).toBe(1);
  });

  it('show floating inputs as unknown', () => {
    const b = new BoardBuilder();
    const g = b.part('and', 0, 0);
    const lamp = b.part('lamp', 6, 0);
    b.wire(g, 'Y', lamp, 'A');
    const m = createMachine(b.build());
    m.runFor(50);
    expect(state(m, lamp)).toBe(-1);
    expect(m.compiled.diagnostics.map((d) => d.code)).toContain('input-unwired');
  });

  it('detect short circuits', () => {
    const b = new BoardBuilder();
    const hi = b.part('constant', 0, 0, { value: 1 });
    const lo = b.part('constant', 0, 4, { value: 0 });
    const lamp = b.part('lamp', 6, 2);
    b.wire(hi, 'Y', lamp, 'A');
    b.wire(lo, 'Y', lamp, 'A');
    const m = createMachine(b.build());
    m.runFor(50);
    expect(state(m, lamp)).toBe(-1);
    expect(codes(m)).toContain('short-circuit');
    expect(m.compiled.diagnostics.map((d) => d.code)).toContain('multi-driver');
  });

  it('freeze a loop that never settles', () => {
    const b = new BoardBuilder();
    const n = b.part('not', 0, 0);
    b.wire(n, 'Y', n, 'A');
    const m = createMachine(b.build());
    m.runFor(100_000);
    expect(codes(m)).toContain('oscillation');
    expect(m.sim.netFrozen[m.net(n, 'Y')]).toBe(1);
  });

  it('can be broken with a stuck-at fault', () => {
    const b = new BoardBuilder();
    const t = b.part('toggle', 0, 0);
    const lamp = b.part('lamp', 6, 0);
    b.wire(t, 'Y', lamp, 'A');
    const m = createMachine(b.build());
    m.runFor(10);
    expect(state(m, lamp)).toBe(0);
    m.injectFault({ kind: 'stuck', net: m.net(t, 'Y'), bit: 0, level: 1 });
    m.runFor(10);
    expect(state(m, lamp)).toBe(1);
    m.clearFaults();
    m.runFor(10);
    expect(state(m, lamp)).toBe(0);
  });
});

describe('building blocks', () => {
  function clocked(build: (b: BoardBuilder, clk: string) => void, hz = 1_000_000): Machine {
    const b = new BoardBuilder();
    const psu = b.part('psu', 0, 0);
    const clk = b.part('clock', 0, 6, { hz });
    b.wire(psu, 'PWR', clk, 'PWR');
    build(b, clk);
    return createMachine(b.build());
  }

  it('counter counts clock edges', () => {
    let counter = '';
    const m = clocked((b, clk) => {
      counter = b.part('counter', 8, 0, { width: 4 });
      b.wire(clk, 'CLK', counter, 'CLK');
    });
    m.runFor(10_250);
    expect(state(m, counter)).toBe(10);
  });

  it('T flip-flops make a ripple counter', () => {
    let q0 = '';
    let q1 = '';
    const m = clocked((b, clk) => {
      const one = b.part('constant', 4, 0, { value: 1 });
      const t0 = b.part('tff', 8, 0);
      const t1 = b.part('tff', 14, 0);
      b.wire(one, 'Y', t0, 'T');
      b.wire(one, 'Y', t1, 'T');
      b.wire(clk, 'CLK', t0, 'CLK');
      b.wire(t0, 'NQ', t1, 'CLK');
      q0 = t0;
      q1 = t1;
    });
    // Edges at 0.5, 1.5, 2.5 µs → 3 counts = binary 11.
    m.runFor(2_800);
    expect([state(m, q1), state(m, q0)]).toEqual([1, 1]);
  });

  it('D flip-flop and register store values on a clock edge', () => {
    const b = new BoardBuilder();
    const d = b.part('toggle', 0, 0, { on: true });
    const btn = b.part('button', 0, 4);
    const ff = b.part('dff', 6, 0);
    const val = b.part('constant', 0, 8, { width: 8, value: 0x5a });
    const reg = b.part('register', 6, 8, { width: 8 });
    b.wire(d, 'Y', ff, 'D');
    b.wire(btn, 'Y', ff, 'CLK');
    b.wire(btn, 'Y', reg, 'CLK');
    b.wire(val, 'Y', reg, 'D');
    const m = createMachine(b.build());
    m.runFor(20);
    expect(state(m, ff)).toBe(0);
    expect(state(m, reg)).toBe(0);
    m.setButton(btn, true);
    m.runFor(20);
    m.setButton(btn, false);
    m.runFor(20);
    expect(state(m, ff)).toBe(1);
    expect(state(m, reg)).toBe(0x5a);
  });

  it('adder, mux, decoder and splitter compute', () => {
    const b = new BoardBuilder();
    const a = b.part('constant', 0, 0, { width: 4, value: 9 });
    const c = b.part('constant', 0, 4, { width: 4, value: 9 });
    const add = b.part('adder', 5, 0, { width: 4 });
    const sum = b.part('hexdigit', 12, 0, { width: 4 });
    const carry = b.part('lamp', 12, 6);
    b.wire(a, 'Y', add, 'A');
    b.wire(c, 'Y', add, 'B');
    b.wire(add, 'S', sum, 'A');
    b.wire(add, 'CO', carry, 'A');

    const sel = b.part('toggle', 0, 12, { on: true });
    const mux = b.part('mux', 5, 12, { width: 4 });
    const muxOut = b.part('hexdigit', 12, 12, { width: 4 });
    b.wire(a, 'Y', mux, 'D0');
    b.wire(add, 'S', mux, 'D1');
    b.wire(sel, 'Y', mux, 'SEL');
    b.wire(mux, 'Y', muxOut, 'A');

    const two = b.part('constant', 0, 20, { width: 2, value: 2 });
    const dec = b.part('decoder', 5, 20, { bits: 2 });
    const y1 = b.part('lamp', 12, 20);
    const y2 = b.part('lamp', 12, 22);
    b.wire(two, 'Y', dec, 'A');
    b.wire(dec, 'Y1', y1, 'A');
    b.wire(dec, 'Y2', y2, 'A');

    const split = b.part('splitter', 5, 28, { width: 4, mode: 'split' });
    const join = b.part('splitter', 10, 28, { width: 4, mode: 'join' });
    const joined = b.part('hexdigit', 15, 28, { width: 4 });
    b.wire(a, 'Y', split, 'BUS');
    for (let i = 0; i < 4; i++) b.wire(split, `B${i}`, join, `B${i}`);
    b.wire(join, 'BUS', joined, 'A');

    const m = createMachine(b.build());
    m.runFor(100);
    expect(state(m, sum)).toBe(2); // 9 + 9 = 18 = 0x12 → digit 2, carry 1
    expect(state(m, carry)).toBe(1);
    expect(state(m, muxOut)).toBe(2);
    expect([state(m, y1), state(m, y2)]).toEqual([0, 1]);
    expect(state(m, joined)).toBe(9);
  });
});
