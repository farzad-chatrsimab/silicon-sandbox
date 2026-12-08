/**
 * Zoom levels. The board is the system view; double-click a part to go deeper:
 *
 * - a custom chip opens its insides on the board canvas (a scope in `doc`), where its
 *   gates are the logic view;
 * - a CPU, RAM or ROM opens a close-up ("lens") over the canvas: the CPU's datapath,
 *   then its ALU as gates; a memory's cells as a big grid.
 *
 * Lenses always sit on top of the chip scopes: Board › My chip › CPU › ALU.
 */
import { defOf } from '../../engine';
import { doc } from './doc.svelte';

export type LensKind = 'cpu' | 'alu' | 'memory';

export interface Lens {
  kind: LensKind;
  /** The part's id on the running machine (`p5/p2` inside a chip), or null if nothing runs it. */
  part: string | null;
  /** The part's id on the level it was opened from. */
  local: string;
  name: string;
}

/** Built-in parts that have a close-up. */
const LENS_OF: Record<string, LensKind> = { cpu: 'cpu', ram: 'memory', rom: 'memory' };

export interface Crumb {
  name: string;
  /** Level to go to when the crumb is clicked (0 = the board). */
  depth: number;
}

class Zoom {
  lenses = $state.raw<Lens[]>([]);

  /** The close-up on screen, if any. */
  get lens(): Lens | null {
    return this.lenses[this.lenses.length - 1] ?? null;
  }

  /** How deep we are (0 = the board). */
  get depth(): number {
    return doc.scope.length + this.lenses.length;
  }

  /** The path back to the board, for the breadcrumb bar. */
  get crumbs(): Crumb[] {
    void doc.version;
    const out: Crumb[] = [{ name: doc.board.name || 'Board', depth: 0 }];
    doc.scope.forEach((s, i) => {
      const def = doc.board.chips.find((c) => c.id === s.chip);
      out.push({ name: def?.name ?? 'Chip', depth: i + 1 });
    });
    this.lenses.forEach((l, i) => out.push({ name: l.name, depth: doc.scope.length + i + 1 }));
    return out;
  }

  /** True when double-clicking this part goes somewhere. */
  canDive(partId: string): boolean {
    const part = doc.target.parts.find((p) => p.id === partId);
    return !!part && (part.type === 'chip' || part.type in LENS_OF);
  }

  /** Go inside a part: a custom chip's design, or a close-up of a CPU or memory. */
  dive(partId: string): boolean {
    const part = doc.target.parts.find((p) => p.id === partId);
    if (!part) return false;
    if (part.type === 'chip') {
      if (this.lenses.length) return false;
      return doc.enter(String(part.props.def ?? ''), doc.flatId(part.id));
    }
    const kind = LENS_OF[part.type];
    if (!kind) return false;
    const name = part.label || defOf(part)?.name || part.type;
    this.lenses = [...this.lenses, { kind, part: doc.flatId(part.id), local: part.id, name }];
    return true;
  }

  /** From the CPU close-up down to its ALU's gates. */
  openAlu(): void {
    const cpu = this.lens;
    if (cpu?.kind !== 'cpu') return;
    this.lenses = [...this.lenses, { ...cpu, kind: 'alu', name: 'ALU' }];
  }

  /** Up one level. False when we are already on the board. */
  back(): boolean {
    if (this.lenses.length) {
      this.lenses = this.lenses.slice(0, -1);
      return true;
    }
    return doc.leave();
  }

  /** Go straight to a level (a breadcrumb was clicked). */
  to(depth: number): void {
    const chips = doc.scope.length;
    if (depth >= chips) {
      this.lenses = this.lenses.slice(0, depth - chips);
      return;
    }
    this.lenses = [];
    while (doc.scope.length > depth && doc.leave()) {
      /* keep going */
    }
  }

  /** Close every close-up (a new board was opened). */
  reset(): void {
    if (this.lenses.length) this.lenses = [];
  }
}

export const zoom = new Zoom();
