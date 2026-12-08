/**
 * Undo/redo with the command pattern. Every edit to a board is a {@link Command} that can
 * apply itself and revert itself, touching only what it changes. {@link History} keeps
 * the two stacks and merges bursts (typing in a field, nudging with the arrow keys) into
 * one undo step.
 */
import type { Board, ChipDef, NoteInstance, PartInstance, Props, WireInstance } from '../../engine';

export interface Command {
  readonly label: string;
  apply(board: Board): void;
  revert(board: Board): void;
  /** Absorb a command that immediately follows this one. Returns true if it did. */
  merge?(next: Command): boolean;
}

export interface Items {
  parts: PartInstance[];
  wires: WireInstance[];
  notes: NoteInstance[];
}

export interface ItemIds {
  parts: string[];
  wires: string[];
  notes: string[];
}

export const NO_ITEMS: Items = { parts: [], wires: [], notes: [] };

function removeById<T extends { id: string }>(list: T[], ids: Set<string>): void {
  let j = 0;
  for (let i = 0; i < list.length; i++) if (!ids.has(list[i]!.id)) list[j++] = list[i]!;
  list.length = j;
}

const find = <T extends { id: string }>(list: T[], id: string): T | undefined =>
  list.find((x) => x.id === id);

/** Add parts, wires and notes (placing from the drawer, pasting, wiring). */
export class AddItems implements Command {
  constructor(
    readonly label: string,
    readonly items: Items,
  ) {}
  apply(b: Board): void {
    b.parts.push(...this.items.parts);
    b.wires.push(...this.items.wires);
    b.notes.push(...this.items.notes);
  }
  revert(b: Board): void {
    removeById(b.parts, new Set(this.items.parts.map((p) => p.id)));
    removeById(b.wires, new Set(this.items.wires.map((w) => w.id)));
    removeById(b.notes, new Set(this.items.notes.map((n) => n.id)));
  }
}

/** Remove items. Removing a part also removes every wire attached to it. */
export class RemoveItems implements Command {
  private parts: [number, PartInstance][] = [];
  private wires: [number, WireInstance][] = [];
  private notes: [number, NoteInstance][] = [];

  constructor(
    readonly label: string,
    board: Board,
    ids: Partial<ItemIds>,
  ) {
    const partIds = new Set(ids.parts ?? []);
    const wireIds = new Set(ids.wires ?? []);
    const noteIds = new Set(ids.notes ?? []);
    board.parts.forEach((p, i) => partIds.has(p.id) && this.parts.push([i, p]));
    board.wires.forEach(
      (w, i) =>
        (wireIds.has(w.id) || partIds.has(w.a.part) || partIds.has(w.b.part)) && this.wires.push([i, w]),
    );
    board.notes.forEach((n, i) => noteIds.has(n.id) && this.notes.push([i, n]));
  }

  get empty(): boolean {
    return !this.parts.length && !this.wires.length && !this.notes.length;
  }

  get count(): number {
    return this.parts.length + this.wires.length + this.notes.length;
  }

  apply(b: Board): void {
    removeById(b.parts, new Set(this.parts.map(([, p]) => p.id)));
    removeById(b.wires, new Set(this.wires.map(([, w]) => w.id)));
    removeById(b.notes, new Set(this.notes.map(([, n]) => n.id)));
  }
  revert(b: Board): void {
    // Re-insert at the original positions (ascending), so drawing order comes back too.
    for (const [i, p] of this.parts) b.parts.splice(i, 0, p);
    for (const [i, w] of this.wires) b.wires.splice(i, 0, w);
    for (const [i, n] of this.notes) b.notes.splice(i, 0, n);
  }
}

type Path = [number, number][] | undefined;

/**
 * Move parts and notes by whole cells. Wires between two moved parts keep their shape;
 * wires with one moved end lose their bend points and route themselves again.
 */
export class MoveItems implements Command {
  readonly label: string;
  private dx: number;
  private dy: number;
  private paths = new Map<string, { before: Path; after: Path }>();

  constructor(
    board: Board,
    readonly partIds: string[],
    readonly noteIds: string[],
    dx: number,
    dy: number,
    label = 'Move',
  ) {
    this.label = label;
    this.dx = dx;
    this.dy = dy;
    const moved = new Set(partIds);
    for (const w of board.wires) {
      const a = moved.has(w.a.part);
      const b = moved.has(w.b.part);
      if (!a && !b) continue;
      if (a && b) {
        if (w.path) this.paths.set(w.id, { before: w.path, after: w.path.map(([x, y]) => [x + dx, y + dy]) });
      } else if (w.path) {
        this.paths.set(w.id, { before: w.path, after: undefined });
      }
    }
  }

  private shift(b: Board, sign: 1 | -1): void {
    const parts = new Set(this.partIds);
    const notes = new Set(this.noteIds);
    for (const p of b.parts) {
      if (!parts.has(p.id)) continue;
      p.x += sign * this.dx;
      p.y += sign * this.dy;
    }
    for (const n of b.notes) {
      if (!notes.has(n.id)) continue;
      n.x += sign * this.dx;
      n.y += sign * this.dy;
    }
    for (const w of b.wires) {
      const change = this.paths.get(w.id);
      if (!change) continue;
      const path = sign > 0 ? change.after : change.before;
      if (path) w.path = path;
      else delete w.path;
    }
  }

  apply(b: Board): void {
    this.shift(b, 1);
  }
  revert(b: Board): void {
    this.shift(b, -1);
  }

  merge(next: Command): boolean {
    if (!(next instanceof MoveItems) || next.label !== this.label) return false;
    if (!sameList(next.partIds, this.partIds) || !sameList(next.noteIds, this.noteIds)) return false;
    this.dx += next.dx;
    this.dy += next.dy;
    for (const [id, change] of next.paths) {
      const mine = this.paths.get(id);
      this.paths.set(id, { before: mine ? mine.before : change.before, after: change.after });
    }
    return true;
  }
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Change a part's properties. Successive edits of the same fields merge into one step. */
export class SetProps implements Command {
  constructor(
    readonly partId: string,
    private before: Props,
    private after: Props,
    readonly label = 'Change property',
  ) {}
  apply(b: Board): void {
    const p = find(b.parts, this.partId);
    if (p) p.props = { ...this.after };
  }
  revert(b: Board): void {
    const p = find(b.parts, this.partId);
    if (p) p.props = { ...this.before };
  }
  private changedKeys(): string[] {
    const keys = new Set([...Object.keys(this.before), ...Object.keys(this.after)]);
    return [...keys].filter((k) => this.before[k] !== this.after[k]).sort();
  }
  merge(next: Command): boolean {
    if (!(next instanceof SetProps) || next.partId !== this.partId) return false;
    if (!sameList(this.changedKeys(), next.changedKeys())) return false;
    this.after = next.after;
    return true;
  }
}

/** Rename a part (its label on the board). */
export class SetLabel implements Command {
  readonly label = 'Rename part';
  constructor(
    readonly partId: string,
    private before: string | undefined,
    private after: string | undefined,
  ) {}
  private set(b: Board, v: string | undefined): void {
    const p = find(b.parts, this.partId);
    if (!p) return;
    if (v) p.label = v;
    else delete p.label;
  }
  apply(b: Board): void {
    this.set(b, this.after);
  }
  revert(b: Board): void {
    this.set(b, this.before);
  }
  merge(next: Command): boolean {
    if (!(next instanceof SetLabel) || next.partId !== this.partId) return false;
    this.after = next.after;
    return true;
  }
}

/** Change a wire's bend points or colour. */
export class SetWire implements Command {
  constructor(
    readonly wireId: string,
    private before: Pick<WireInstance, 'path' | 'color'>,
    private after: Pick<WireInstance, 'path' | 'color'>,
    readonly label = 'Reshape wire',
  ) {}
  private set(b: Board, v: Pick<WireInstance, 'path' | 'color'>): void {
    const w = find(b.wires, this.wireId);
    if (!w) return;
    if (v.path?.length) w.path = v.path.map(([x, y]) => [x, y]);
    else delete w.path;
    if (v.color === undefined) delete w.color;
    else w.color = v.color;
  }
  apply(b: Board): void {
    this.set(b, this.after);
  }
  revert(b: Board): void {
    this.set(b, this.before);
  }
}

/** Change a note's text, size or colour. */
export class UpdateNote implements Command {
  constructor(
    readonly noteId: string,
    private before: Partial<NoteInstance>,
    private after: Partial<NoteInstance>,
    readonly label = 'Edit note',
  ) {}
  apply(b: Board): void {
    const n = find(b.notes, this.noteId);
    if (n) Object.assign(n, this.after);
  }
  revert(b: Board): void {
    const n = find(b.notes, this.noteId);
    if (n) Object.assign(n, this.before);
  }
  merge(next: Command): boolean {
    if (!(next instanceof UpdateNote) || next.noteId !== this.noteId || next.label !== this.label)
      return false;
    this.after = { ...this.after, ...next.after };
    return true;
  }
}

export class RenameBoard implements Command {
  readonly label = 'Rename board';
  constructor(
    private before: string,
    private after: string,
  ) {}
  apply(b: Board): void {
    b.name = this.after;
  }
  revert(b: Board): void {
    b.name = this.before;
  }
  merge(next: Command): boolean {
    if (!(next instanceof RenameBoard)) return false;
    this.after = next.after;
    return true;
  }
}

const cloneChip = (c: ChipDef): ChipDef => JSON.parse(JSON.stringify(c)) as ChipDef;

/** Add custom chip designs the board doesn't have yet (packaging, placing from the library). */
export class AddChipDefs implements Command {
  private added: string[] = [];
  constructor(
    readonly label: string,
    readonly defs: ChipDef[],
  ) {}
  apply(b: Board): void {
    this.added = [];
    for (const d of this.defs) {
      if (b.chips.some((c) => c.id === d.id)) continue;
      b.chips.push(cloneChip(d));
      this.added.push(d.id);
    }
  }
  revert(b: Board): void {
    removeById(b.chips, new Set(this.added));
  }
}

/** Replace a chip design with another version of it (leaving the inside of a chip after editing it). */
export class SetChipDef implements Command {
  constructor(
    readonly label: string,
    readonly before: ChipDef,
    readonly after: ChipDef,
  ) {}
  private put(b: Board, def: ChipDef): void {
    const i = b.chips.findIndex((c) => c.id === def.id);
    if (i >= 0) b.chips[i] = cloneChip(def);
    else b.chips.push(cloneChip(def));
  }
  apply(b: Board): void {
    this.put(b, this.after);
  }
  revert(b: Board): void {
    this.put(b, this.before);
  }
}

/** Several commands as one undo step. */
export class Batch implements Command {
  constructor(
    readonly label: string,
    readonly commands: Command[],
  ) {}
  apply(b: Board): void {
    for (const c of this.commands) c.apply(b);
  }
  revert(b: Board): void {
    for (let i = this.commands.length - 1; i >= 0; i--) this.commands[i]!.revert(b);
  }
}

/** The undo and redo stacks. */
export class History {
  private done: Command[] = [];
  private undone: Command[] = [];
  private lastAt = -Infinity;

  constructor(
    private readonly limit = 300,
    /** Commands closer together than this (ms) may merge. */
    private readonly mergeWindow = 1000,
  ) {}

  /** Apply `cmd` to `board` and record it. */
  run(board: Board, cmd: Command, now = Date.now()): void {
    cmd.apply(board);
    this.undone = [];
    const top = this.done[this.done.length - 1];
    if (top?.merge && now - this.lastAt < this.mergeWindow && top.merge(cmd)) {
      this.lastAt = now;
      return;
    }
    this.done.push(cmd);
    if (this.done.length > this.limit) this.done.shift();
    this.lastAt = now;
  }

  /** Record a command that has already been applied (it can be undone like any other). */
  record(cmd: Command): void {
    this.undone = [];
    this.done.push(cmd);
    if (this.done.length > this.limit) this.done.shift();
    this.seal();
  }

  /** Stop the next command from merging into the last one (e.g. after a pointer-up). */
  seal(): void {
    this.lastAt = -Infinity;
  }

  undo(board: Board): Command | null {
    const cmd = this.done.pop();
    if (!cmd) return null;
    cmd.revert(board);
    this.undone.push(cmd);
    this.seal();
    return cmd;
  }

  redo(board: Board): Command | null {
    const cmd = this.undone.pop();
    if (!cmd) return null;
    cmd.apply(board);
    this.done.push(cmd);
    this.seal();
    return cmd;
  }

  clear(): void {
    this.done = [];
    this.undone = [];
    this.seal();
  }

  get undoLabel(): string | null {
    return this.done[this.done.length - 1]?.label ?? null;
  }

  get redoLabel(): string | null {
    return this.undone[this.undone.length - 1]?.label ?? null;
  }
}
