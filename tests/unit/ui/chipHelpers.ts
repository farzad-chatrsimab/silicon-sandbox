/** Boards with custom chips, shared by the chip tests. */
import { BoardBuilder, cloneBoard, createMachine, type Board, type LogicView } from '../../../src/engine';
import { packageParts, planPins } from '../../../src/ui/state/chips';

/** Two switches into a half adder made of loose gates, lighting two lamps. */
export function halfAdder(): Board {
  const b = new BoardBuilder();
  b.part('toggle', 0, 0, {}, 'A', 'ta');
  b.part('toggle', 0, 6, {}, 'B', 'tb');
  b.part('xor', 8, 0, {}, undefined, 'gx');
  b.part('and', 8, 6, {}, undefined, 'ga');
  b.part('lamp', 16, 0, {}, 'SUM', 'ls');
  b.part('lamp', 16, 6, {}, 'CARRY', 'lc');
  b.wire('ta', 'Y', 'gx', 'A');
  b.wire('tb', 'Y', 'gx', 'B');
  b.wire('ta', 'Y', 'ga', 'A');
  b.wire('tb', 'Y', 'ga', 'B');
  b.wire('gx', 'Y', 'ls', 'A');
  b.wire('ga', 'Y', 'lc', 'A');
  return b.build();
}

/** The lamps' states for every combination of the two switches. */
export function truthTable(board: Board): number[][] {
  const rows: number[][] = [];
  for (const [a, b] of [
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ] as const) {
    const copy = cloneBoard(board);
    copy.parts.find((p) => p.id === 'ta')!.props.on = a;
    copy.parts.find((p) => p.id === 'tb')!.props.on = b;
    const m = createMachine(copy);
    m.runFor(1000);
    const lamp = (id: string) => (m.part(id)!.view() as LogicView).state;
    rows.push([lamp('ls'), lamp('lc')]);
  }
  return rows;
}

/** Package the half adder's two gates into a chip called HA (id `chip-ha`). */
export function packHalfAdder(board: Board) {
  const made = packageParts(
    board,
    ['gx', 'ga'],
    planPins(board, ['gx', 'ga']),
    { name: 'HA', color: 13, icon: [] },
    'chip-ha',
  )!;
  made.cmd.apply(board);
  return made;
}

/** A half adder chip packaged again, with a lamp, inside an outer chip. */
export function nestedChips() {
  const board = halfAdder();
  const inner = packHalfAdder(board);
  const outer = packageParts(board, [inner.instance, 'ls'], planPins(board, [inner.instance, 'ls']), {
    name: 'Outer',
    color: 9,
    icon: [],
  })!;
  outer.cmd.apply(board);
  return { board, inner, outer };
}
