import { describe, expect, it } from 'vitest';
import { BoardBuilder, cloneBoard } from '../../../src/engine';
import {
  AddItems,
  Batch,
  History,
  MoveItems,
  RemoveItems,
  SetProps,
  UpdateNote,
} from '../../../src/ui/state/commands';

function sample() {
  const b = new BoardBuilder('Test');
  const t = b.part('toggle', 0, 0, {}, undefined, 't');
  const g = b.part('not', 6, 0, {}, undefined, 'g');
  const l = b.part('lamp', 12, 0, {}, undefined, 'l');
  b.wire(t, 'Y', g, 'A', undefined, undefined);
  b.wire(g, 'Y', l, 'A', [[10, 4]]);
  b.note(0, 8, 10, 3, 'hello');
  const board = b.build();
  return { board, t, g, l };
}

describe('commands', () => {
  it('AddItems and RemoveItems undo exactly', () => {
    const { board } = sample();
    const before = cloneBoard(board);
    const add = new AddItems('Add', {
      parts: [{ id: 'x', type: 'not', x: 20, y: 0, props: {} }],
      wires: [],
      notes: [],
    });
    add.apply(board);
    expect(board.parts.map((p) => p.id)).toContain('x');
    add.revert(board);
    expect(board).toEqual(before);
  });

  it('removing a part removes its wires and restores them in place', () => {
    const { board, g } = sample();
    const before = cloneBoard(board);
    const cmd = new RemoveItems('Delete', board, { parts: [g] });
    cmd.apply(board);
    expect(board.parts.map((p) => p.id)).not.toContain(g);
    expect(board.wires).toHaveLength(0);
    cmd.revert(board);
    expect(board).toEqual(before);
  });

  it('moving keeps wires attached: bends shift when both ends move, reset when one does', () => {
    const { board, g, l } = sample();
    const before = cloneBoard(board);
    const both = new MoveItems(board, [g, l], [], 2, 3);
    both.apply(board);
    const bent = board.wires.find((w) => w.a.part === g)!;
    expect(bent.path).toEqual([[12, 7]]);
    both.revert(board);
    expect(board).toEqual(before);

    const one = new MoveItems(board, [l], [], 1, 0);
    one.apply(board);
    expect(board.wires.find((w) => w.a.part === g)!.path).toBeUndefined();
    one.revert(board);
    expect(board).toEqual(before);
  });

  it('merges bursts of edits to the same field into one undo step', () => {
    const { board, t } = sample();
    const h = new History();
    const p0 = board.parts.find((p) => p.id === t)!.props;
    h.run(board, new SetProps(t, p0, { ...p0, on: true }), 1000);
    h.run(board, new SetProps(t, { ...p0, on: true }, { ...p0, on: false }), 1200);
    h.run(board, new SetProps(t, { ...p0, on: false }, { ...p0, on: true }), 1400);
    expect(board.parts.find((p) => p.id === t)!.props.on).toBe(true);
    h.undo(board);
    expect(board.parts.find((p) => p.id === t)!.props.on).toBeUndefined();
    expect(h.undoLabel).toBeNull();
  });

  it('does not merge after a pause, after seal() or for different fields', () => {
    const { board, t } = sample();
    const h = new History();
    const props = () => board.parts.find((p) => p.id === t)!.props;
    h.run(board, new SetProps(t, props(), { ...props(), on: true }), 0);
    h.run(board, new SetProps(t, props(), { ...props(), on: false }), 5000);
    h.seal();
    h.run(board, new SetProps(t, props(), { ...props(), on: true }), 5100);
    h.run(board, new SetProps(t, props(), { ...props(), extra: 1 }), 5200);
    let steps = 0;
    while (h.undo(board)) steps++;
    expect(steps).toBe(4);
    expect(props()).toEqual({});
  });

  it('redo replays and a new edit clears the redo stack', () => {
    const { board } = sample();
    const h = new History();
    const n = board.notes[0]!;
    h.run(board, new UpdateNote(n.id, { text: 'hello' }, { text: 'bye' }), 0);
    h.undo(board);
    expect(board.notes[0]!.text).toBe('hello');
    expect(h.redoLabel).toBe('Edit note');
    h.redo(board);
    expect(board.notes[0]!.text).toBe('bye');
    h.undo(board);
    h.run(board, new UpdateNote(n.id, { color: 9 }, { color: 8 }, 'Note colour'), 10);
    expect(h.redoLabel).toBeNull();
  });

  it('Batch applies in order and reverts in reverse', () => {
    const { board, g } = sample();
    const before = cloneBoard(board);
    const batch = new Batch('Both', [
      new MoveItems(board, [g], [], 1, 1),
      new RemoveItems('x', board, { notes: [board.notes[0]!.id] }),
    ]);
    batch.apply(board);
    expect(board.notes).toHaveLength(0);
    batch.revert(board);
    expect(board).toEqual(before);
  });
});
