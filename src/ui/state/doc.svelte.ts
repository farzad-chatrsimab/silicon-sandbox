/**
 * The board being edited, as reactive state (Svelte 5 runes).
 *
 * The board itself is a plain object (`$state.raw`): commands mutate it in place and then
 * bump `version`, which is what components and the canvas watch. This keeps big boards
 * fast (no deep proxies) while staying fully reactive.
 */
import { compileBoard, emptyBoard, type Board, type CompiledBoard, type Diagnostic } from '../../engine';
import { BoardLayout } from '../board/geometry';
import { History, type Command, type ItemIds } from './commands';
import { settings } from './settings.svelte';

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

  private history = new History();
  private cachedLayout: BoardLayout | null = null;
  private layoutVersion = -1;
  private layoutStyle = '';
  private compileTimer: ReturnType<typeof setTimeout> | null = null;

  /** Geometry of the current board version (rebuilt lazily). */
  get layout(): BoardLayout {
    const style = settings.data.wireStyle;
    if (!this.cachedLayout || this.layoutVersion !== this.version || this.layoutStyle !== style) {
      this.cachedLayout = new BoardLayout(this.board, style);
      this.layoutVersion = this.version;
      this.layoutStyle = style;
    }
    return this.cachedLayout;
  }

  /** Apply an edit (undoable). */
  run(cmd: Command): void {
    this.history.run(this.board, cmd);
    this.changed();
  }

  /** Stop the next edit from merging into the previous undo step. */
  seal(): void {
    this.history.seal();
  }

  undo(): string | null {
    const cmd = this.history.undo(this.board);
    if (!cmd) return null;
    this.pruneSelection();
    this.changed();
    return cmd.label;
  }

  redo(): string | null {
    const cmd = this.history.redo(this.board);
    if (!cmd) return null;
    this.pruneSelection();
    this.changed();
    return cmd.label;
  }

  /** Replace the whole board (new, load, import). Clears undo history. */
  load(board: Board, savedId: string | null = null): void {
    this.board = board;
    this.savedId = savedId;
    this.history.clear();
    this.selection = NO_SELECTION;
    this.changed();
    this.dirty = false;
    this.dirtySinceSave = false;
    this.loads++;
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
    const parts = new Set(this.board.parts.map((p) => p.id));
    const wires = new Set(this.board.wires.map((w) => w.id));
    const notes = new Set(this.board.notes.map((n) => n.id));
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
