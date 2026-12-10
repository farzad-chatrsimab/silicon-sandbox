/**
 * The board being edited, as reactive state (Svelte 5 runes).
 *
 * The board itself is a plain object (`$state.raw`): commands mutate it in place and then
 * bump `version`, which is what components and the canvas watch. This keeps big boards
 * fast (no deep proxies) while staying fully reactive.
 *
 * You can also go *inside* a custom chip and edit its design (`enter`/`leave`). Then
 * `target` is the chip's insides, dressed up as a board, and edits go there; `board` is
 * still the whole board, which is what runs, saves and shares. Each level has its own
 * undo history; leaving a chip records the whole visit as one undo step outside.
 */
import {
  BOARD_FORMAT,
  compileBoard,
  emptyBoard,
  type Board,
  type ChipDef,
  type CompiledBoard,
  type Diagnostic,
} from '../../engine';
import { BoardLayout } from '../board/geometry';
import { syncPins } from './chips';
import { Batch, History, RemoveItems, SetChipDef, type Command, type ItemIds } from './commands';
import { settings } from './settings.svelte';
import { visit } from './visit';

export interface Selection {
  parts: ReadonlySet<string>;
  wires: ReadonlySet<string>;
  notes: ReadonlySet<string>;
}

export const NO_SELECTION: Selection = { parts: new Set(), wires: new Set(), notes: new Set() };

export function selectionOf(ids: Partial<ItemIds>): Selection {
  return {
    parts: new Set(ids.parts ?? []),
    wires: new Set(ids.wires ?? []),
    notes: new Set(ids.notes ?? []),
  };
}

export const selectionSize = (s: Selection) => s.parts.size + s.wires.size + s.notes.size;

/** A level inside a custom chip. */
export interface Scope {
  /** The chip design being looked at. */
  chip: string;
  /**
   * Flattened id of the chip on the running board that we went into (`p5`, or `p5/p2`
   * for a chip inside a chip): live values come from it. Null when there is none.
   */
  instance: string | null;
}

const cloneChip = (c: ChipDef): ChipDef => JSON.parse(JSON.stringify(c)) as ChipDef;

class BoardDoc {
  board = $state.raw<Board>(emptyBoard());
  /** Bumped on every change to the board (edits, undo, redo, load). */
  version = $state(0);
  selection = $state.raw<Selection>(NO_SELECTION);
  undoLabel = $state<string | null>(null);
  redoLabel = $state<string | null>(null);
  /** Problems found by compiling the board (updated shortly after each change). */
  diagnostics = $state.raw<Diagnostic[]>([]);
  compiled = $state.raw<CompiledBoard | null>(null);
  /** The board version `compiled` was made from. */
  compiledVersion = $state(-1);
  /** True when the board has edits that are not autosaved yet. */
  dirty = $state(false);
  /** Bumped every time a whole board is loaded (the canvas re-fits the view). */
  loads = $state(0);
  /** The "My boards" entry this board was opened from or last saved to. */
  savedId = $state<string | null>(null);
  /** Edited since it was last saved to (or opened from) My boards. */
  dirtySinceSave = $state(false);
  /** The chips we went inside, outermost first (empty: we are on the board itself). */
  scope = $state.raw<Scope[]>([]);

  /** One undo history per level (the board, then each chip we are inside). */
  private histories: History[] = [new History()];
  /** Each chip's design as it was when we went in. */
  private entered: ChipDef[] = [];
  private targetCache: { def: ChipDef; root: Board; board: Board } | null = null;
  private cachedLayout: BoardLayout | null = null;
  private layoutVersion = -1;
  private layoutStyle = '';
  private layoutTarget: Board | null = null;
  private compileTimer: ReturnType<typeof setTimeout> | null = null;

  private get history(): History {
    return this.histories[this.histories.length - 1]!;
  }

  /** The chip design we are inside, or null on the board itself. */
  get chip(): ChipDef | null {
    const s = this.scope;
    if (!s.length) return null;
    const id = s[s.length - 1]!.chip;
    return this.board.chips.find((c) => c.id === id) ?? null;
  }

  /**
   * The id the running machine gives a part on this level: `p5/p2` for part `p2` inside
   * chip `p5`. Null when the chip we are in has no copy on the board (nothing runs it).
   */
  flatId(id: string): string | null {
    const top = this.scope[this.scope.length - 1];
    if (!top) return id;
    return top.instance ? `${top.instance}/${id}` : null;
  }

  /**
   * What is being edited: the board, or the inside of the chip we are in (its parts,
   * wires and notes, shared with the design itself, so edits change the design).
   */
  get target(): Board {
    const def = this.chip;
    if (!def) return this.board;
    const c = this.targetCache;
    if (c && c.def === def && c.root === this.board) return c.board;
    def.notes ??= [];
    const board: Board = {
      format: BOARD_FORMAT,
      version: 1,
      name: def.name,
      parts: def.parts,
      wires: def.wires,
      notes: def.notes,
      chips: this.board.chips,
    };
    this.targetCache = { def, root: this.board, board };
    return board;
  }

  /** Geometry of the current version of what is being edited (rebuilt lazily). */
  get layout(): BoardLayout {
    const style = settings.data.wireStyle;
    const target = this.target;
    if (
      !this.cachedLayout ||
      this.layoutVersion !== this.version ||
      this.layoutStyle !== style ||
      this.layoutTarget !== target
    ) {
      this.cachedLayout = new BoardLayout(target, style);
      this.layoutVersion = this.version;
      this.layoutStyle = style;
      this.layoutTarget = target;
    }
    return this.cachedLayout;
  }

  /** Apply an edit (undoable). */
  run(cmd: Command): void {
    this.history.run(this.target, cmd);
    this.changed();
  }

  /** Stop the next edit from merging into the previous undo step. */
  seal(): void {
    this.history.seal();
  }

  undo(): string | null {
    const cmd = this.history.undo(this.target);
    if (!cmd) return null;
    this.pruneSelection();
    this.changed();
    return cmd.label;
  }

  redo(): string | null {
    const cmd = this.history.redo(this.target);
    if (!cmd) return null;
    this.pruneSelection();
    this.changed();
    return cmd.label;
  }

  /** Go inside a custom chip (to see it work, or to change its design). */
  enter(chip: string, instance: string | null): boolean {
    const def = this.board.chips.find((c) => c.id === chip);
    if (!def || this.scope.some((s) => s.chip === chip)) return false;
    this.entered.push(cloneChip(def));
    this.histories.push(new History());
    this.scope = [...this.scope, { chip, instance }];
    this.moved();
    return true;
  }

  /**
   * Come back out of the chip we are in. Pin parts added, removed or renamed inside
   * become the chip's pins, and the whole visit becomes one undo step outside.
   */
  leave(): boolean {
    const s = this.scope;
    if (!s.length) return false;
    const id = s[s.length - 1]!.chip;
    const before = this.entered.pop()!;
    this.histories.pop();
    this.scope = s.slice(0, -1);
    this.targetCache = null;
    const i = this.board.chips.findIndex((c) => c.id === id);
    let def = this.board.chips[i];
    let edited = false;
    if (def) {
      const synced = syncPins(def, this.board.chips);
      if (synced) this.board.chips[i] = def = synced;
      edited = JSON.stringify(def) !== JSON.stringify(before);
    }
    if (def && edited) {
      const label = `Edit chip “${def.name}”`;
      const steps: Command[] = [new SetChipDef(label, before, cloneChip(def))];
      // Wires out here that went to pins the chip no longer has.
      const pins = new Set(def.pins.map((p) => p.id));
      const gone = new Set(before.pins.map((p) => p.id).filter((pid) => !pins.has(pid)));
      if (gone.size) {
        const outside = this.target;
        const copies = new Set(
          outside.parts.filter((p) => p.type === 'chip' && p.props.def === id).map((p) => p.id),
        );
        const loose = (e: { part: string; port: string }) => copies.has(e.part) && gone.has(e.port);
        const wires = outside.wires.filter((w) => loose(w.a) || loose(w.b)).map((w) => w.id);
        if (wires.length) {
          const rm = new RemoveItems(label, outside, { wires });
          rm.apply(outside);
          steps.push(rm);
        }
      }
      this.history.record(steps.length > 1 ? new Batch(label, steps) : steps[0]!);
    }
    this.moved();
    if (edited) this.changed();
    return true;
  }

  /** Back out to the board itself. */
  leaveAll(): void {
    while (this.leave()) {
      /* keep going */
    }
  }

  /** We moved to another level: nothing is selected there yet and the picture changes. */
  private moved(): void {
    this.selection = NO_SELECTION;
    this.targetCache = null;
    this.undoLabel = this.history.undoLabel;
    this.redoLabel = this.history.redoLabel;
    this.version++;
  }

  /** Replace the whole board (new, load, import). Clears undo history. */
  load(board: Board, savedId: string | null = null): void {
    this.board = board;
    this.savedId = savedId;
    this.scope = [];
    this.entered = [];
    this.histories = [new History()];
    this.targetCache = null;
    this.selection = NO_SELECTION;
    this.changed();
    this.dirty = false;
    this.dirtySinceSave = false;
    this.loads++;
    visit.boardOpened = true;
    this.validateNow();
  }

  select(sel: Selection): void {
    this.selection = sel;
  }

  selectIds(ids: Partial<ItemIds>): void {
    this.selection = selectionOf(ids);
  }

  clearSelection(): void {
    if (selectionSize(this.selection)) this.selection = NO_SELECTION;
  }

  /** The single selected part id, if exactly one part (and nothing else) is selected. */
  get selectedPart(): string | null {
    const s = this.selection;
    return s.parts.size === 1 && !s.wires.size && !s.notes.size ? [...s.parts][0]! : null;
  }

  /**
   * The running machine changed the board (a switch flipped while running, a disk
   * written): save it, but don't make it an undo step.
   */
  touchLive(): void {
    this.version++;
    this.dirty = true;
    this.dirtySinceSave = true;
    this.scheduleValidate();
  }

  /** Call after a command changed the board. */
  changed(): void {
    this.version++;
    this.undoLabel = this.history.undoLabel;
    this.redoLabel = this.history.redoLabel;
    this.dirty = true;
    this.dirtySinceSave = true;
    this.scheduleValidate();
  }

  private pruneSelection(): void {
    const s = this.selection;
    if (!selectionSize(s)) return;
    const b = this.target;
    const parts = new Set(b.parts.map((p) => p.id));
    const wires = new Set(b.wires.map((w) => w.id));
    const notes = new Set(b.notes.map((n) => n.id));
    this.selection = {
      parts: new Set([...s.parts].filter((id) => parts.has(id))),
      wires: new Set([...s.wires].filter((id) => wires.has(id))),
      notes: new Set([...s.notes].filter((id) => notes.has(id))),
    };
  }

  private scheduleValidate(): void {
    if (this.compileTimer) clearTimeout(this.compileTimer);
    this.compileTimer = setTimeout(() => this.validateNow(), 120);
  }

  /** Compile the board now and publish its diagnostics. */
  validateNow(): void {
    if (this.compileTimer) clearTimeout(this.compileTimer);
    this.compileTimer = null;
    const compiled = compileBoard(this.board);
    this.compiled = compiled;
    this.compiledVersion = this.version;
    this.diagnostics = compiled.diagnostics;
  }
}

export const doc = new BoardDoc();
