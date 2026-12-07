import { describe, expect, it } from 'vitest';
import {
  BOARD_FORMAT,
  BoardBuilder,
  compileBoard,
  createMachine,
  normalizeBoard,
  type ChipDef,
} from '../../../src/engine';
import type { LogicPart } from '../../../src/engine/logic/components';
import { codes, computerBoard, runToHalt } from './helpers';

const diagCodes = (b: BoardBuilder) => compileBoard(b.build()).diagnostics.map((d) => d.code);

/** A half adder packaged as a custom chip: pins A, B in; S, C out. */
const halfAdder: ChipDef = {
  id: 'half-adder',
  name: 'Half Adder',
  color: 13,
  icon: [],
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
    { id: 'pb', type: 'pin', x: 0, y: 4, props: { dir: 'in', label: 'B' } },
    { id: 'x', type: 'xor', x: 4, y: 0, props: {} },
    { id: 'n', type: 'and', x: 4, y: 4, props: {} },
    { id: 'ps', type: 'pin', x: 10, y: 0, props: { dir: 'out', label: 'S' } },
    { id: 'pc', type: 'pin', x: 10, y: 4, props: { dir: 'out', label: 'C' } },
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

describe('board compiler', () => {
  it('merges wires through junctions into one net', () => {
    const b = new BoardBuilder();
    const t = b.part('toggle', 0, 0);
    const j = b.part('junction', 5, 1);
    const l1 = b.part('lamp', 8, 0);
    const l2 = b.part('lamp', 8, 3);
    const w1 = b.wire(t, 'Y', j, 'J');
    const w2 = b.wire(j, 'J', l1, 'A');
    const w3 = b.wire(j, 'J', l2, 'A');
    const c = compileBoard(b.build());
    const n = c.portNet[`${l1}:A`]!;
    expect(c.portNet[`${l2}:A`]).toBe(n);
    expect(c.portNet[`${t}:Y`]).toBe(n);
    expect([c.wireNet[w1], c.wireNet[w2], c.wireNet[w3]]).toEqual([n, n, n]);
    expect(c.nets[n]!.kind).toBe('logic');
    expect(c.nets[n]!.ports).toContain(`${j}:J`);
    // Junctions are only wiring: nothing to simulate.
    expect(c.parts.map((p) => p.type)).not.toContain('junction');
  });

  it('refuses to join different kinds of signal', () => {
    const b = new BoardBuilder();
    const cpu = b.part('cpu', 0, 0);
    const ram = b.part('ram', 20, 0);
    b.wire(cpu, 'A', ram, 'D'); // address bus into a data port
    const c = compileBoard(b.build());
    expect(c.diagnostics.map((d) => d.code)).toContain('wire-mismatch');
    expect(c.nets[c.portNet[`${ram}:D`]!]!.kind).toBe('invalid');
  });

  it('notices mismatched widths', () => {
    const b = new BoardBuilder();
    const k = b.part('constant', 0, 0, { width: 4, value: 5 });
    const lamp = b.part('lamp', 6, 0);
    b.wire(k, 'Y', lamp, 'A');
    expect(diagCodes(b)).toContain('width-mismatch');
  });

  it('explains a computer with no power or clock', () => {
    const b = new BoardBuilder();
    b.part('cpu', 0, 0);
    const codes = diagCodes(b);
    expect(codes).toContain('no-power');
    expect(codes).toContain('no-clock');
  });

  it('finds memory that overlaps on the bus', () => {
    const { board, ids } = computerBoard('LDA 0xA0\nHLT', {
      extra: (b, ids) => {
        const ram2 = b.part('ram', 0, 30, { base: 0xa0, size: 16 });
        b.power(ids.psu, [ram2]);
        b.buses(ids.cpu, [ram2]);
      },
    });
    const c = compileBoard(board);
    const overlap = c.diagnostics.find((d) => d.code === 'address-overlap');
    expect(overlap).toBeDefined();
    expect(overlap!.parts).toContain(ids.ram);
    // …and at run time, both answer the read: a bus conflict.
    const m = createMachine(board);
    runToHalt(m, m.cpu(ids.cpu)!);
    expect(codes(m)).toContain('bus-conflict');
  });

  it('flattens custom chips into ordinary parts', () => {
    const b = new BoardBuilder();
    b.chip(halfAdder);
    const ta = b.part('toggle', 0, 0, { on: true });
    const tb = b.part('toggle', 0, 4, { on: true });
    const chip = b.part('chip', 6, 0, { def: 'half-adder' }, 'HA');
    const s = b.part('lamp', 14, 0);
    const c = b.part('lamp', 14, 4);
    b.wire(ta, 'Y', chip, 'A');
    b.wire(tb, 'Y', chip, 'B');
    b.wire(chip, 'S', s, 'A');
    b.wire(chip, 'C', c, 'A');
    const compiled = compileBoard(b.build());
    const inner = compiled.parts.find((p) => p.id === `${chip}/x`);
    expect(inner).toMatchObject({ type: 'xor', top: chip });
    expect(inner!.name).toContain('HA');
    expect(compiled.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);

    const m = createMachine(b.build());
    const lamp = (id: string) => (m.part(id) as LogicPart).state;
    m.runFor(100);
    expect([lamp(s), lamp(c)]).toEqual([0, 1]); // 1 + 1 = 10
    m.setProps(tb, { on: false });
    m.runFor(100);
    expect([lamp(s), lamp(c)]).toEqual([1, 0]);
  });

  it('stops chips that contain themselves', () => {
    const loop: ChipDef = {
      ...halfAdder,
      id: 'loop',
      parts: [...halfAdder.parts, { id: 'me', type: 'chip', x: 0, y: 8, props: { def: 'loop' } }],
    };
    const b = new BoardBuilder();
    b.chip(loop);
    b.part('chip', 0, 0, { def: 'loop' });
    b.part('chip', 0, 10, { def: 'nope' });
    const codes = diagCodes(b);
    expect(codes).toContain('recursive-chip');
    expect(codes).toContain('missing-chip');
  });

  it('finds loops made only of gates', () => {
    const latch = new BoardBuilder();
    const n1 = latch.part('nor', 6, 0);
    const n2 = latch.part('nor', 6, 6);
    latch.wire(n1, 'Y', n2, 'A');
    latch.wire(n2, 'Y', n1, 'B');
    const c = compileBoard(latch.build());
    expect(c.loopSeeds).toEqual([c.portNet[`${n1}:Y`]]);

    // A flip-flop feeding itself is not a loop of gates: it only changes on a clock edge.
    const ff = new BoardBuilder();
    const d = ff.part('dff', 0, 0);
    ff.wire(d, 'NQ', d, 'D');
    expect(compileBoard(ff.build()).loopSeeds).toEqual([]);
  });
});

describe('board import', () => {
  it('drops anything malformed and says what', () => {
    const { board, problems } = normalizeBoard({
      name: 'x'.repeat(100),
      parts: [
        { id: 'a', type: 'toggle', x: 'left', y: 2, props: { on: true } },
        { id: 'a', type: 'lamp', x: 0, y: 0 },
        { id: 'b', type: 'warp-drive', x: 0, y: 0 },
        { id: 'c', type: 'lamp', x: 99999, y: 3, props: {} },
        { id: 'd', type: 'chip', x: 0, y: 0, props: { def: 'missing' } },
        'garbage',
      ],
      wires: [
        { id: 'w1', a: { part: 'a', port: 'Y' }, b: { part: 'c', port: 'A' } },
        { id: 'w2', a: { part: 'a', port: 'Y' }, b: { part: 'ghost', port: 'A' } },
        { id: 'w1', a: { part: 'a', port: 'Y' }, b: { part: 'c', port: 'A' } },
      ],
      notes: [{ id: 'n1', text: 'hello', w: -4 }],
    });
    expect(board.format).toBe(BOARD_FORMAT);
    expect(board.name.length).toBeLessThanOrEqual(60);
    expect(board.parts.map((p) => p.id)).toEqual(['a', 'c']);
    expect(board.parts[0]!.x).toBe(0);
    expect(board.parts[1]!.x).toBe(5000);
    expect(board.wires.map((w) => w.id)).toEqual(['w1']);
    expect(board.notes[0]!.w).toBe(2);
    expect(problems.join(' ')).toMatch(/does not say it is a Silicon Sandbox board/);
    expect(problems.join(' ')).toMatch(/Unknown part type "warp-drive"/);
    expect(problems.join(' ')).toMatch(/duplicate id/);
    expect(problems.join(' ')).toMatch(/custom chip without its design/);
    expect(normalizeBoard('nope').problems).toEqual(['This is not a Silicon Sandbox board.']);
  });

  it('round-trips a built board unchanged', () => {
    const { board } = computerBoard('LDI 1\nHLT');
    const again = normalizeBoard(JSON.parse(JSON.stringify(board)));
    expect(again.problems).toEqual([]);
    expect(again.board).toEqual(board);
  });
});
