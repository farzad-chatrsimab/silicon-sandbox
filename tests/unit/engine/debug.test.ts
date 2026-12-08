import { describe, expect, it } from 'vitest';
import {
  BoardBuilder,
  compileBoard,
  compileExpr,
  createMachine,
  isExprError,
  Machine,
  Runner,
  type CompiledExpr,
  type ExprEnv,
  type RunnerEvent,
} from '../../../src/engine';
import { codes, computer, computerBoard } from './helpers';

const env = (regs: Record<string, number>, mem: Record<number, number> = {}): ExprEnv => ({
  reg: (r) => regs[r] ?? 0,
  mem: (a) => mem[a] ?? 0,
});

function value(text: string, e: ExprEnv, symbols?: Record<string, number>): number {
  const c = compileExpr(text, symbols);
  if (isExprError(c)) throw new Error(c.error);
  return (c as CompiledExpr).eval(e);
}

const COUNTER = `
COUNT = 0x80
        LDI 0
loop:   ADD #1
        STA COUNT
        OUT 2
        JMP loop`;

describe('debugger expressions', () => {
  it('reads registers, flags, memory and symbols', () => {
    const e = env({ a: 5, b: 3, pc: 0x10, flags: 0b011, z: 1, c: 1, n: 0 }, { 0x80: 42, 0x81: 7 });
    expect(value('A + B * 2', e)).toBe(11);
    expect(value('(A + B) * 2', e)).toBe(16);
    expect(value('[0x80]', e)).toBe(42);
    expect(value('[COUNT + 1]', e, { count: 0x80 })).toBe(7);
    expect(value('A == 5 && Z', e)).toBe(1);
    expect(value('A = 6', e)).toBe(0);
    expect(value('A != 6 || N', e)).toBe(1);
    expect(value('~A', e)).toBe(0xfa);
    expect(value("'A' + 1", e)).toBe(66);
    expect(value('$10 >> 1 | %1', e)).toBe(9);
    expect(value('PC >= 0x10', e)).toBe(1);
    expect(value('7 / 0', e)).toBe(0);
  });

  it('explains mistakes with a position', () => {
    const bad = compileExpr('A + ');
    expect(isExprError(bad)).toBe(true);
    const unknown = compileExpr('[SCORE]');
    expect(isExprError(unknown) && unknown.error).toMatch(/SCORE/);
    const extra = compileExpr('A B');
    expect(isExprError(extra) && extra.at).toBe(2);
    expect(compileExpr('[A').toString()).toBeTruthy();
    expect(isExprError(compileExpr('[A'))).toBe(true);
  });
});

describe('breakpoints', () => {
  it('stop before an instruction with a watched opcode', () => {
    const { m, ids, cpu } = computer(COUNTER);
    m.setDebug(ids.cpu, { pcs: [], writes: [], opcodes: [0x61], conditions: [] });
    const r = m.runFor(1_000_000);
    expect(r.reason).toBe('breakpoint');
    expect(r.hit).toMatchObject({ kind: 'opcode', text: 'OUT' });
    // Stopped before running OUT: the byte at PC is its opcode.
    expect(m.peekAddr(ids.cpu, cpu.pc)).toBe(0x61);
  });

  it('stop when a condition turns true, not again while it stays true', () => {
    const { m, ids } = computer(COUNTER);
    const errors = m.setDebug(ids.cpu, {
      pcs: [],
      writes: [],
      opcodes: [],
      conditions: ['[COUNT] == 5'],
      symbols: { COUNT: 0x80 },
    });
    expect(errors).toEqual([]);
    const r = m.runFor(1_000_000);
    expect(r.hit).toMatchObject({ kind: 'condition', text: '[COUNT] == 5' });
    expect(m.peekAddr(ids.cpu, 0x80)).toBe(5);
    // Still 5 for a few instructions: carrying on runs past it until it turns true again.
    const again = m.runFor(1_000);
    expect(again.reason).toBe('time');
  });

  it('report conditions that make no sense', () => {
    const { m, ids } = computer(COUNTER);
    const errors = m.setDebug(ids.cpu, { pcs: [], writes: [], opcodes: [], conditions: ['[NOPE] > 2'] });
    expect(errors[0]).toMatch(/NOPE/);
  });

  it('survive an edit to the board while running', () => {
    const { board, ids } = computerBoard(COUNTER);
    const events: RunnerEvent[] = [];
    const runner = new Runner((e) => events.push(e), { now: () => 0 });
    runner.handle({ type: 'board', board, version: 1 });
    runner.handle({
      type: 'debug',
      cpu: ids.cpu,
      spec: { pcs: [], writes: [], opcodes: [0x61], conditions: [] },
    });
    // Moving a part and adding a lamp rebuilds the machine with its live state.
    const edited = structuredClone(board);
    edited.parts.push({ id: 'extra', type: 'lamp', x: 0, y: 40, props: {} });
    runner.handle({ type: 'board', board: edited, version: 2 });
    runner.handle({ type: 'step', unit: 'instruction' });
    const r = runner.machine!.runFor(1_000_000);
    expect(r.hit?.kind).toBe('opcode');
  });
});

describe('peeking memory', () => {
  it('reads what the CPU would read, without touching the bus', () => {
    const { m, ids } = computer('LDI 7\nSTA 0x90\nHLT');
    m.runFor(200_000);
    const events = m.fabric.lastEventId;
    expect(m.peekAddr(ids.cpu, 0x00)).toBe(0x10); // LDI's opcode, in ROM
    expect(m.peekAddr(ids.cpu, 0x90)).toBe(7); // RAM
    expect(m.peekAddr(ids.cpu, 0xfe)).toBe(0xff); // nobody there
    expect(m.fabric.lastEventId).toBe(events);
  });
});

describe('logic analyzer recording', () => {
  it('records every edge of a clock with its time', () => {
    const b = new BoardBuilder();
    const psu = b.part('psu', 0, 10);
    const clock = b.part('clock', 0, 0, { hz: 1000 });
    const lamp = b.part('lamp', 8, 0);
    b.wire(clock, 'CLK', lamp, 'A');
    b.power(psu, [clock]);
    const m = createMachine(b.build());
    m.setTrace([`${clock}:CLK`]);
    m.runFor(5_000_000); // 5 ms = 5 periods
    const t = m.frame().trace!;
    const samples = [];
    for (let i = 0; i < t.length; i += 5) samples.push({ ch: t[i], time: t[i + 1], v: t[i + 2] });
    expect(samples.every((s) => s.ch === 0)).toBe(true);
    const rises = samples.filter((s, i) => i > 0 && s.v === 1);
    expect(rises.length).toBeGreaterThanOrEqual(4);
    // One millisecond apart.
    expect(rises[1]!.time! - rises[0]!.time!).toBe(1_000_000);
    // A frame with nothing new carries no samples.
    expect(m.frame().trace).toBeNull();
  });

  it('records values moving on the data bus', () => {
    const { m, ids } = computer('LDI 0x42\nSTA 0x90\nHLT');
    m.setTrace([`${ids.cpu}:D`, `${ids.cpu}:A`]);
    m.runFor(100_000);
    const t = m.frame().trace!;
    const data: number[] = [];
    for (let i = 0; i < t.length; i += 5) if (t[i] === 0) data.push(t[i + 2]!);
    expect(data).toContain(0x42);
  });

  it('marks a gap when too much happens between two frames', () => {
    const { m, ids } = computer(COUNTER, { hz: 1_000_000 });
    m.setTrace([`${ids.clock}:CLK`]);
    m.runFor(20_000_000); // 20 ms of a 1 MHz clock: 40,000 edges
    const f = m.frame();
    expect(f.traceGap).toBeGreaterThan(0);
    // The last sample per channel is the value at the end of the frame.
    expect(f.trace!.at(-4)).toBe(m.time);
  });
});

describe('faults', () => {
  it('stuck wires are remembered by pin, so they survive a rebuild', () => {
    const b = new BoardBuilder();
    const t = b.part('toggle', 0, 0);
    const lamp = b.part('lamp', 6, 0);
    b.wire(t, 'Y', lamp, 'A');
    const board = b.build();
    const m = createMachine(board);
    m.injectFault({ kind: 'stuck', port: `${lamp}:A`, bit: 0, level: 1 });
    m.runFor(10);
    expect(codes(m)).toContain('stuck-wire');
    // Rebuild with a different net numbering (an extra part first).
    const edited = structuredClone(board);
    edited.parts.unshift({ id: 'first', type: 'toggle', x: 0, y: 10, props: {} });
    const m2 = new Machine(compileBoard(edited), { carry: m.carry() });
    m2.runFor(10);
    expect(m2.part(lamp)!.view()).toMatchObject({ state: 1 });
    m2.repairFault(`${t}:Y`, 0);
    m2.runFor(10);
    expect(m2.part(lamp)!.view()).toMatchObject({ state: 0 });
    expect(codes(m2)).not.toContain('stuck-wire');
  });

  it('explains flipped bits', () => {
    const { m, ids } = computer(COUNTER);
    m.runFor(10_000);
    m.injectFault({ kind: 'flip', part: ids.cpu, target: 'a', bit: 7 });
    expect(codes(m)).toContain('bit-flip');
  });
});
