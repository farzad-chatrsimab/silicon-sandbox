import { describe, expect, it } from 'vitest';
import { BoardBuilder, compileBoard, emptyBoard, normalizeBoard } from '../../../src/engine';
import {
  chipClosure,
  countInstances,
  findInstance,
  packageParts,
  planPins,
  previewChip,
  relookChip,
  syncPins,
  unpackChip,
} from '../../../src/ui/state/chips';
import { copyItems, pasteItems } from '../../../src/ui/state/edits';
import { halfAdder, nestedChips, packHalfAdder, truthTable } from './chipHelpers';

describe('custom chips', () => {
  it('finds one pin per wire leaving the group, named after what is outside', () => {
    const board = halfAdder();
    const pins = planPins(board, ['gx', 'ga']);
    expect(pins.map((p) => [p.label, p.dir, p.side])).toEqual([
      ['A', 'in', 'left'],
      ['SUM', 'out', 'right'],
      ['B', 'in', 'left'],
      ['CARRY', 'out', 'right'],
    ]);
    const a = pins.find((p) => p.label === 'A')!;
    // One input pin feeds both gates.
    expect(a.inner).toHaveLength(2);
    expect(a.outer).toEqual([{ part: 'ta', port: 'Y' }]);
  });

  it('packages gates into a chip that works exactly like them', () => {
    const board = halfAdder();
    const before = truthTable(board);
    expect(before).toEqual([
      [0, 0],
      [1, 0],
      [1, 0],
      [0, 1],
    ]);
    const pins = planPins(board, ['gx', 'ga']);
    const made = packageParts(
      board,
      ['gx', 'ga'],
      pins,
      { name: 'Half adder', color: 13, icon: [] },
      'chip-ha',
    );
    expect(made).not.toBeNull();
    made!.cmd.apply(board);
    expect(board.parts.map((p) => p.type).sort()).toEqual(['chip', 'lamp', 'lamp', 'toggle', 'toggle']);
    expect(board.chips).toHaveLength(1);
    const def = board.chips[0]!;
    expect(def.pins.map((p) => p.id)).toEqual(['A', 'SUM', 'B', 'CARRY']);
    expect(def.parts.filter((p) => p.type === 'pin')).toHaveLength(4);
    expect(compileBoard(board).diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(truthTable(board)).toEqual(before);

    // It survives a share link (normalizing) and still works.
    const { board: again } = normalizeBoard(JSON.parse(JSON.stringify(board)));
    expect(truthTable(again)).toEqual(before);

    // Undo puts the loose gates back.
    made!.cmd.revert(board);
    expect(board.chips).toHaveLength(0);
    expect(board.parts.map((p) => p.id).sort()).toEqual(['ga', 'gx', 'lc', 'ls', 'ta', 'tb']);
    expect(truthTable(board)).toEqual(before);
  });

  it('unpacks a chip back into working gates', () => {
    const board = halfAdder();
    const before = truthTable(board);
    const made = packageParts(board, ['gx', 'ga'], planPins(board, ['gx', 'ga']), {
      name: 'HA',
      color: 13,
      icon: [],
    })!;
    made.cmd.apply(board);
    const un = unpackChip(board, made.instance)!;
    un.cmd.apply(board);
    expect(board.parts.some((p) => p.type === 'chip')).toBe(false);
    expect(board.parts.filter((p) => p.type === 'xor' || p.type === 'and')).toHaveLength(2);
    expect(truthTable(board)).toEqual(before);
  });

  it('nests chips and finds the designs a design needs', () => {
    const board = halfAdder();
    const inner = packageParts(board, ['gx', 'ga'], planPins(board, ['gx', 'ga']), {
      name: 'HA',
      color: 13,
      icon: [],
    })!;
    inner.cmd.apply(board);
    // Package the half-adder chip again, with a lamp, into an outer chip.
    const outer = packageParts(board, [inner.instance, 'ls'], planPins(board, [inner.instance, 'ls']), {
      name: 'Outer',
      color: 9,
      icon: [],
    })!;
    outer.cmd.apply(board);
    expect(chipClosure(outer.def.id, board.chips).map((d) => d.name)).toEqual(['Outer', 'HA']);
    expect(countInstances(board, inner.def.id)).toBe(1);
    expect(findInstance(board, inner.def.id)).toBe(`${outer.instance}/${inner.instance}`);
    expect(compileBoard(board).diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('makes pins from chip pin parts placed inside the group', () => {
    const b = new BoardBuilder();
    b.part('pin', 0, 0, { label: 'X', dir: 'in' }, undefined, 'px');
    b.part('not', 6, 0, {}, undefined, 'g');
    b.part('pin', 12, 0, { label: 'Y', dir: 'out' }, undefined, 'py');
    b.wire('px', 'P', 'g', 'A');
    b.wire('g', 'Y', 'py', 'P');
    const board = b.build();
    const pins = planPins(board, ['px', 'g', 'py']);
    expect(pins.map((p) => [p.label, p.dir, p.pinPart])).toEqual([
      ['X', 'in', 'px'],
      ['Y', 'out', 'py'],
    ]);
    const made = packageParts(board, ['px', 'g', 'py'], pins, { name: 'Inverter', color: 13, icon: [] })!;
    made.cmd.apply(board);
    expect(made.def.pins.map((p) => p.inner)).toEqual(['px', 'py']);
    expect(made.def.parts.filter((p) => p.type === 'pin')).toHaveLength(2);
  });

  it('keeps the pins in step with the chip pin parts inside a design', () => {
    const board = halfAdder();
    packHalfAdder(board);
    const def = board.chips[0]!;
    expect(syncPins(def)).toBeNull();
    // A new pin part inside becomes a new pin, and the chip grows to fit it.
    def.parts.push({ id: 'pin9', type: 'pin', x: 0, y: 20, props: { label: 'en', dir: 'in' } });
    const more = syncPins(def)!;
    expect(more.pins.map((p) => p.id)).toEqual(['A', 'SUM', 'B', 'CARRY', 'EN']);
    expect(more.pins[4]).toMatchObject({ label: 'EN', side: 'left', pos: 5, inner: 'pin9' });
    expect(more.h).toBeGreaterThan(def.h);
    // Taking a pin part out takes its pin away.
    const sum = more.pins.find((p) => p.id === 'SUM')!.inner;
    const fewer = syncPins({ ...more, parts: more.parts.filter((p) => p.id !== sum) })!;
    expect(fewer.pins.map((p) => p.id)).toEqual(['A', 'B', 'CARRY', 'EN']);
  });

  it('restyles a design without breaking the wires to it', () => {
    const board = halfAdder();
    const before = truthTable(board);
    packHalfAdder(board);
    const after = relookChip(board.chips[0]!, { name: 'Adder', color: 9, icon: ['9.......'] }, [
      { id: 'B', label: 'b2', side: 'left' },
      { id: 'A', label: 'a1', side: 'left' },
      { id: 'SUM', label: 'S', side: 'bottom' },
      { id: 'CARRY', label: 'C', side: 'right' },
    ]);
    expect(after.pins.map((p) => `${p.id}:${p.label}@${p.side}${p.pos}`)).toEqual([
      'B:B2@left1',
      'A:A1@left3',
      'SUM:S@bottom1',
      'CARRY:C@right1',
    ]);
    // The pin parts inside are renamed too.
    expect(after.parts.find((p) => p.id === after.pins[0]!.inner)!.props.label).toBe('B2');
    expect(after).toMatchObject({ name: 'Adder', color: 9, icon: ['9.......'] });
    board.chips[0] = after;
    expect(compileBoard(board).diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(truthTable(board)).toEqual(before);
  });

  it('previews a chip from a list of pins', () => {
    const def = previewChip({ name: 'Blinker', color: 8, icon: [] }, [
      { label: 'CLK', kind: 'clk', width: 1, dir: 'in', side: 'left' },
      { label: 'Q', kind: 'bit', width: 1, dir: 'out', side: 'right' },
      { label: 'PWR', kind: 'pwr', width: 0, dir: 'in', side: 'top' },
    ]);
    expect(def.pins.map((p) => `${p.label}@${p.side}${p.pos}`)).toEqual([
      'CLK@left1',
      'Q@right1',
      'PWR@top1',
    ]);
    expect(def.w).toBeGreaterThanOrEqual(4);
    expect(def.h).toBe(3);
  });

  it('copies a chip together with the designs nested inside it', () => {
    const { board, outer } = nestedChips();
    const clip = copyItems(board, { parts: [outer.instance], wires: [], notes: [] })!;
    expect(clip.chips.map((c) => c.name).sort()).toEqual(['HA', 'Outer']);
    const other = emptyBoard();
    const pasted = pasteItems(other, clip, 0, 0)!;
    pasted.cmd.apply(other);
    expect(other.chips).toHaveLength(2);
    expect(compileBoard(other).diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    pasted.cmd.revert(other);
    expect(other.chips).toHaveLength(0);
  });
});
