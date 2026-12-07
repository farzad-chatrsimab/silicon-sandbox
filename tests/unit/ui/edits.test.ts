import { describe, expect, it } from 'vitest';
import { BoardBuilder, cloneBoard, compileBoard, emptyBoard } from '../../../src/engine';
import { BoardLayout } from '../../../src/ui/board/geometry';
import { connect, copyItems, pasteItems, placePart, splitWire } from '../../../src/ui/state/edits';
import { decodeBoard, encodeBoard } from '../../../src/ui/state/share';
import { prebuiltComputer } from '../../../src/boards/prebuilt';

function chain() {
  const b = new BoardBuilder();
  const t = b.part('toggle', 0, 0, {}, undefined, 't');
  const l = b.part('lamp', 14, 0, {}, undefined, 'l');
  const l2 = b.part('lamp', 14, 8, {}, undefined, 'l2');
  b.wire(t, 'Y', l, 'A');
  return { board: b.build(), t, l, l2 };
}

describe('board edits', () => {
  it('places parts with fresh ids', () => {
    const board = emptyBoard();
    const a = placePart(board, 'not', 0, 0);
    a.cmd.apply(board);
    const b = placePart(board, 'not', 4, 0);
    b.cmd.apply(board);
    expect(a.id).not.toBe(b.id);
    expect(board.parts).toHaveLength(2);
  });

  it('refuses self-connections and duplicate wires', () => {
    const { board, t, l } = chain();
    expect(connect(board, { part: t, port: 'Y' }, { part: t, port: 'Y' })).toBeNull();
    expect(connect(board, { part: l, port: 'A' }, { part: t, port: 'Y' })).toBeNull();
  });

  it('branches a wire through a new junction, and undoes cleanly', () => {
    const { board, t, l, l2 } = chain();
    const before = cloneBoard(board);
    const layout = new BoardLayout(board, 'auto');
    const wire = board.wires[0]!;
    const route = layout.route(wire)!;
    const at = { x: (route[0]!.x + route[1]!.x) / 2, y: route[0]!.y };
    const r = splitWire(board, layout, wire, 0, at, { part: l2, port: 'A' })!;
    r.cmd.apply(board);
    expect(board.parts.find((p) => p.id === r.junction)?.type).toBe('junction');
    expect(board.wires).toHaveLength(3);
    expect(board.wires.every((w) => w.a.part === r.junction || w.b.part === r.junction)).toBe(true);
    // Both lamps now hang off the same net as the toggle.
    const c = compileBoard(board);
    const net = (part: string, port: string) => c.portNet[`${part}:${port}`];
    expect(net(l, 'A')).toBe(net(t, 'Y'));
    expect(net(l2, 'A')).toBe(net(t, 'Y'));
    r.cmd.revert(board);
    expect(board).toEqual(before);
  });

  it('copies and pastes with new ids and remapped wires', () => {
    const { board, t, l } = chain();
    const clip = copyItems(board, { parts: [t, l], wires: [], notes: [] })!;
    expect(clip.items.wires).toHaveLength(1);
    const r = pasteItems(board, clip, 0, 20)!;
    r.cmd.apply(board);
    expect(board.parts).toHaveLength(5);
    const [nt, nl] = r.ids.parts;
    expect(nt).not.toBe(t);
    const pasted = board.parts.find((p) => p.id === nt)!;
    expect(pasted.y).toBe(20);
    const w = board.wires.find((x) => r.ids.wires.includes(x.id))!;
    expect([w.a.part, w.b.part].sort()).toEqual([nt, nl].sort());
  });
});

describe('share links', () => {
  it('round-trips a whole computer through the URL encoding', () => {
    const board = prebuiltComputer();
    const encoded = encodeBoard(board);
    expect(encoded).toMatch(/^[A-Za-z0-9+\-$_]+$/);
    const decoded = decodeBoard(encoded)!;
    expect(decoded.problems).toEqual([]);
    expect(decoded.board).toEqual(board);
  });

  it('rejects broken links', () => {
    expect(decodeBoard('not-a-board')).toBeNull();
    expect(decodeBoard(encodeBoard(prebuiltComputer()).slice(0, 40))).toBeNull();
  });
});
