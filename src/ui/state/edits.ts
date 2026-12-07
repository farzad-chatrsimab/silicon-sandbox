/**
 * Board edits built from commands: placing parts, wiring, splitting wires with junctions,
 * copy and paste. Pure functions: they look at the board and return a command to run.
 */
import {
  boardIds,
  defOf,
  nextId,
  type Board,
  type ChipDef,
  type NoteInstance,
  type PartInstance,
  type Props,
  type WireEnd,
  type WireInstance,
} from '../../engine';
import type { BoardLayout, Pt } from '../board/geometry';
import { AddItems, Batch, RemoveItems, type Command, type ItemIds, type Items } from './commands';

/** Ids already used on a board (and by items about to be added). */
function idPool(board: Board): Set<string> {
  return new Set(boardIds(board));
}

function take(pool: Set<string>, prefix: string): string {
  const id = nextId(pool, prefix);
  pool.add(id);
  return id;
}

export function placePart(
  board: Board,
  type: string,
  x: number,
  y: number,
  props: Props = {},
  label?: string,
): { cmd: Command; id: string } {
  const pool = idPool(board);
  const def = defOf({ type, props }, board.chips);
  const part: PartInstance = { id: take(pool, 'p'), type, x, y, props: { ...props } };
  if (label) part.label = label;
  return {
    cmd: new AddItems(`Place ${def?.name ?? type}`, { parts: [part], wires: [], notes: [] }),
    id: part.id,
  };
}

export function addNote(
  board: Board,
  x: number,
  y: number,
  text = 'Double-click to write a note.',
): { cmd: Command; id: string } {
  const pool = idPool(board);
  const note: NoteInstance = { id: take(pool, 'n'), x, y, w: 12, h: 4, text, color: 9 };
  return { cmd: new AddItems('Add note', { parts: [], wires: [], notes: [note] }), id: note.id };
}

/** Bend points (in cells) for a polyline of cell centres, dropping the two pin tips. */
function bendsOf(pts: Pt[]): [number, number][] {
  return pts.slice(1, -1).map((p) => [Math.floor(p.x), Math.floor(p.y)]);
}

export function connect(
  board: Board,
  a: WireEnd,
  b: WireEnd,
  path?: [number, number][],
): { cmd: Command; id: string } | null {
  if (a.part === b.part && a.port === b.port) return null;
  const dup = board.wires.find((w) => (same(w.a, a) && same(w.b, b)) || (same(w.a, b) && same(w.b, a)));
  if (dup) return null;
  const pool = idPool(board);
  const wire: WireInstance = { id: take(pool, 'w'), a: { ...a }, b: { ...b } };
  if (path?.length) wire.path = path;
  return { cmd: new AddItems('Connect wire', { parts: [], wires: [wire], notes: [] }), id: wire.id };
}

const same = (x: WireEnd, y: WireEnd) => x.part === y.part && x.port === y.port;

/** The cell centre on a wire's route nearest to `at`, where a junction can sit. */
export function snapToRoute(route: Pt[], segment: number, at: Pt): Pt {
  const a = route[segment]!;
  const b = route[segment + 1]!;
  const horizontal = Math.abs(a.y - b.y) < 1e-9;
  if (horizontal) {
    const lo = Math.min(a.x, b.x);
    const hi = Math.max(a.x, b.x);
    return { x: Math.min(hi, Math.max(lo, Math.floor(at.x) + 0.5)), y: a.y };
  }
  const lo = Math.min(a.y, b.y);
  const hi = Math.max(a.y, b.y);
  return { x: a.x, y: Math.min(hi, Math.max(lo, Math.floor(at.y) + 0.5)) };
}

/**
 * Split a wire with a new junction at `at` (on the wire), keeping the wire's shape, and
 * optionally connect `from` to the junction. This is how wires branch.
 */
export function splitWire(
  board: Board,
  layout: BoardLayout,
  wire: WireInstance,
  segment: number,
  at: Pt,
  from?: WireEnd,
  fromPath?: [number, number][],
): { cmd: Command; junction: string } | null {
  const route = layout.route(wire);
  if (!route) return null;
  const c = snapToRoute(route, segment, at);
  const pool = idPool(board);
  const j: PartInstance = {
    id: take(pool, 'j'),
    type: 'junction',
    x: Math.floor(c.x),
    y: Math.floor(c.y),
    props: {},
  };
  const first: WireInstance = { id: take(pool, 'w'), a: { ...wire.a }, b: { part: j.id, port: 'J' } };
  const second: WireInstance = { id: take(pool, 'w'), a: { part: j.id, port: 'J' }, b: { ...wire.b } };
  const p1 = bendsOf([...route.slice(0, segment + 1), c]);
  const p2 = bendsOf([c, ...route.slice(segment + 1)]);
  if (p1.length) first.path = p1;
  if (p2.length) second.path = p2;
  if (wire.color !== undefined) first.color = second.color = wire.color;
  const wires = [first, second];
  if (from) {
    const branch: WireInstance = { id: take(pool, 'w'), a: { ...from }, b: { part: j.id, port: 'J' } };
    if (fromPath?.length) branch.path = fromPath;
    wires.push(branch);
  }
  const cmd = new Batch(from ? 'Branch wire' : 'Add junction', [
    new RemoveItems('', board, { wires: [wire.id] }),
    new AddItems('', { parts: [j], wires, notes: [] }),
  ]);
  return { cmd, junction: j.id };
}

/** Delete things. Returns null when there is nothing to delete. */
export function remove(board: Board, ids: Partial<ItemIds>): RemoveItems | null {
  const cmd = new RemoveItems('Delete', board, ids);
  if (cmd.empty) return null;
  return cmd;
}

// ------------------------------------------------------------------ clipboard

/** What goes on the clipboard: items plus the custom chip designs they use. */
export interface Clip {
  format: 'silicon-sandbox/clip';
  items: Items;
  chips: ChipDef[];
}

/** Copy the selected items (wires only when both ends are copied too). */
export function copyItems(board: Board, ids: ItemIds): Clip | null {
  const parts = new Set(ids.parts);
  const items: Items = {
    parts: board.parts.filter((p) => parts.has(p.id)),
    wires: board.wires.filter((w) => parts.has(w.a.part) && parts.has(w.b.part)),
    notes: board.notes.filter((n) => ids.notes.includes(n.id)),
  };
  if (!items.parts.length && !items.notes.length) return null;
  const chipIds = new Set(items.parts.filter((p) => p.type === 'chip').map((p) => String(p.props.def)));
  const clip: Clip = {
    format: 'silicon-sandbox/clip',
    items: JSON.parse(JSON.stringify(items)) as Items,
    chips: board.chips.filter((c) => chipIds.has(c.id)),
  };
  return clip;
}

/** Paste a clip with fresh ids, shifted by (dx, dy). Returns the new ids for selecting. */
export function pasteItems(
  board: Board,
  clip: Clip,
  dx: number,
  dy: number,
): { cmd: Command; ids: ItemIds; chips: ChipDef[] } | null {
  if (!clip.items.parts.length && !clip.items.notes.length) return null;
  const pool = idPool(board);
  const map = new Map<string, string>();
  const parts = clip.items.parts.map((p) => {
    const id = take(pool, p.type === 'junction' ? 'j' : 'p');
    map.set(p.id, id);
    return { ...p, id, x: p.x + dx, y: p.y + dy, props: { ...p.props } };
  });
  const wires = clip.items.wires
    .filter((w) => map.has(w.a.part) && map.has(w.b.part))
    .map((w) => {
      const copy: WireInstance = {
        id: take(pool, 'w'),
        a: { part: map.get(w.a.part)!, port: w.a.port },
        b: { part: map.get(w.b.part)!, port: w.b.port },
      };
      if (w.path) copy.path = w.path.map(([x, y]) => [x + dx, y + dy]);
      if (w.color !== undefined) copy.color = w.color;
      return copy;
    });
  const notes = clip.items.notes.map((n) => ({ ...n, id: take(pool, 'n'), x: n.x + dx, y: n.y + dy }));
  // Bring along chip designs the board doesn't have yet.
  const known = new Set(board.chips.map((c) => c.id));
  const chips = clip.chips.filter((c) => !known.has(c.id));
  const add = new AddItems('Paste', { parts, wires, notes });
  const cmd: Command = chips.length ? new Batch('Paste', [new AddChips(chips), add]) : add;
  return {
    cmd,
    ids: { parts: parts.map((p) => p.id), wires: wires.map((w) => w.id), notes: notes.map((n) => n.id) },
    chips,
  };
}

/** Add custom chip designs to the board (pasting or placing a chip from the library). */
export class AddChips implements Command {
  readonly label = 'Add chip design';
  constructor(readonly chips: ChipDef[]) {}
  apply(b: Board): void {
    b.chips.push(...this.chips);
  }
  revert(b: Board): void {
    const ids = new Set(this.chips.map((c) => c.id));
    b.chips = b.chips.filter((c) => !ids.has(c.id));
  }
}

export function isClip(v: unknown): v is Clip {
  return !!v && typeof v === 'object' && (v as Clip).format === 'silicon-sandbox/clip' && !!(v as Clip).items;
}
