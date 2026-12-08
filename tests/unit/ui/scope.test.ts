import { describe, expect, it } from 'vitest';
import { RemoveItems } from '../../../src/ui/state/commands';
import { doc } from '../../../src/ui/state/doc.svelte';
import { halfAdder, nestedChips, packHalfAdder } from './chipHelpers';

const toSum =
  (instance: string) => (w: { a: { part: string; port: string }; b: { part: string; port: string } }) =>
    (w.a.part === instance && w.a.port === 'SUM') || (w.b.part === instance && w.b.port === 'SUM');

describe('going inside a chip', () => {
  it('edits the design inside, and the whole visit is one undo step outside', () => {
    const board = halfAdder();
    const { def, instance } = packHalfAdder(board);
    doc.load(board);

    expect(doc.enter(def.id, instance)).toBe(true);
    expect(doc.target.parts.map((p) => p.type)).toContain('xor');
    expect(doc.flatId('gx')).toBe(`${instance}/gx`);

    // Inside, take away the pin part behind SUM: edits there have their own undo.
    const sum = doc.chip!.pins.find((p) => p.id === 'SUM')!.inner;
    doc.run(new RemoveItems('Remove pin', doc.target, { parts: [sum] }));
    expect(doc.undoLabel).toBe('Remove pin');

    // Back out: the chip lost its SUM pin, and the wire outside that went to it.
    expect(doc.leave()).toBe(true);
    expect(doc.scope).toEqual([]);
    expect(doc.board.chips[0]!.pins.map((p) => p.id)).toEqual(['A', 'B', 'CARRY']);
    expect(doc.board.wires.some(toSum(instance))).toBe(false);
    expect(doc.undoLabel).toBe('Edit chip “HA”');

    doc.undo();
    expect(doc.board.chips[0]!.pins.map((p) => p.id)).toEqual(['A', 'SUM', 'B', 'CARRY']);
    expect(doc.board.wires.some(toSum(instance))).toBe(true);
    doc.redo();
    expect(doc.board.wires.some(toSum(instance))).toBe(false);
  });

  it('leaves no undo step when nothing changed inside', () => {
    const board = halfAdder();
    const { def, instance } = packHalfAdder(board);
    doc.load(board);
    expect(doc.undoLabel).toBeNull();
    doc.enter(def.id, instance);
    doc.leave();
    expect(doc.undoLabel).toBeNull();
  });

  it('goes down through nested chips, never into a chip it is already inside', () => {
    const { board, inner, outer } = nestedChips();
    doc.load(board);
    expect(doc.enter(outer.def.id, outer.instance)).toBe(true);
    expect(doc.enter(inner.def.id, doc.flatId(inner.instance))).toBe(true);
    expect(doc.scope.map((s) => s.instance)).toEqual([outer.instance, `${outer.instance}/${inner.instance}`]);
    expect(doc.flatId('gx')).toBe(`${outer.instance}/${inner.instance}/gx`);
    expect(doc.enter(outer.def.id, null)).toBe(false);
    doc.leaveAll();
    expect(doc.scope).toEqual([]);
    expect(doc.target).toBe(doc.board);
  });
});
