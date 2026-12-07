import { describe, expect, it } from 'vitest';
import { BoardBuilder } from '../../../src/engine';
import {
  BoardLayout,
  hitTest,
  itemsInRect,
  routeWire,
  simplify,
  type Pt,
} from '../../../src/ui/board/geometry';

function board() {
  const b = new BoardBuilder();
  const t = b.part('toggle', 0, 0, {}, undefined, 't');
  const g = b.part('not', 10, 4, {}, undefined, 'g');
  b.wire(t, 'Y', g, 'A');
  b.note(0, 12, 8, 3, 'note');
  return new BoardLayout(b.build(), 'auto');
}

const orthogonal = (pts: Pt[]) =>
  pts.every((p, i) => i === 0 || p.x === pts[i - 1]!.x || p.y === pts[i - 1]!.y);

describe('board geometry', () => {
  it('puts pin tips half a cell outside the body, on cell centres', () => {
    const layout = board();
    const g = layout.parts.get('g')!;
    const a = layout.port('g', 'A')!;
    expect(a.def.side).toBe('left');
    expect(a.tip.x).toBe(g.rect.x - 0.5);
    expect(a.tip.y % 1).toBe(0.5);
    const y = layout.port('g', 'Y')!;
    expect(y.tip.x).toBe(g.rect.x + g.rect.w + 0.5);
  });

  it('routes wires with right angles from tip to tip', () => {
    const layout = board();
    const w = layout.board.wires[0]!;
    const pts = layout.route(w)!;
    expect(pts[0]).toEqual(layout.port('t', 'Y')!.tip);
    expect(pts[pts.length - 1]).toEqual(layout.port('g', 'A')!.tip);
    expect(orthogonal(pts)).toBe(true);
  });

  it('follows bend points and stays orthogonal', () => {
    const layout = board();
    const a = layout.port('t', 'Y')!;
    const b = layout.port('g', 'A')!;
    const pts = routeWire(a, b, [[4, 9]]);
    expect(pts.some((p) => p.x === 4.5 && p.y === 9.5)).toBe(true);
    expect(orthogonal(pts)).toBe(true);
    const free = routeWire(a, b, [[4, 9]], 'freehand');
    expect(free).toHaveLength(3);
  });

  it('simplify drops duplicate and collinear points', () => {
    expect(
      simplify([
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 2, y: 0 },
        { x: 2, y: 3 },
      ]),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 3 },
    ]);
  });

  it('hit-tests pins before parts, then wires and notes', () => {
    const layout = board();
    const a = layout.port('g', 'A')!;
    expect(hitTest(layout, a.tip)).toMatchObject({ kind: 'port' });
    const g = layout.parts.get('g')!;
    expect(
      hitTest(layout, { x: g.rect.x + g.rect.w / 2, y: g.rect.y + g.rect.h / 2 }, 0.3, false),
    ).toMatchObject({ kind: 'part' });
    const pts = layout.route(layout.board.wires[0]!)!;
    const mid = { x: (pts[1]!.x + pts[2]!.x) / 2, y: (pts[1]!.y + pts[2]!.y) / 2 };
    expect(hitTest(layout, mid, 0.3, false)).toMatchObject({ kind: 'wire' });
    expect(hitTest(layout, { x: 4, y: 13 })).toMatchObject({ kind: 'note' });
    expect(hitTest(layout, { x: 40, y: 40 })).toEqual({ kind: 'none' });
  });

  it('finds the items inside a rubber band', () => {
    const layout = board();
    const found = itemsInRect(layout, { x: -2, y: -2, w: 30, h: 12 });
    expect(found.parts.sort()).toEqual(['g', 't']);
    expect(found.wires).toHaveLength(1);
    expect(found.notes).toHaveLength(0);
  });
});
