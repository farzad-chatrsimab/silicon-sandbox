/**
 * "My chips": custom chip designs saved in this browser, ready to use on any board.
 * A design is saved together with every design nested inside it, so it always works.
 */
import type { ChipDef } from '../../engine';
import { chipClosure } from './chips';
import { loadChipLibrary, saveChipLibrary } from './persist';

const clone = (c: ChipDef): ChipDef => JSON.parse(JSON.stringify(c)) as ChipDef;

class ChipLibrary {
  chips = $state.raw<ChipDef[]>([]);
  ready = $state(false);
  private loading: Promise<void> | null = null;

  load(): Promise<void> {
    this.loading ??= loadChipLibrary().then((list) => {
      this.chips = list;
      this.ready = true;
    });
    return this.loading;
  }

  get(id: string): ChipDef | undefined {
    return this.chips.find((c) => c.id === id);
  }

  /** True when the library has this design exactly as given. */
  same(def: ChipDef): boolean {
    const mine = this.get(def.id);
    return !!mine && JSON.stringify(mine) === JSON.stringify(def);
  }

  /** Save a design (and the designs nested in it, looked up in `from`), replacing older copies. */
  async save(id: string, from: readonly ChipDef[]): Promise<ChipDef[]> {
    await this.load();
    const defs = chipClosure(id, from).map(clone);
    const ids = new Set(defs.map((d) => d.id));
    this.chips = [...this.chips.filter((c) => !ids.has(c.id)), ...defs];
    await saveChipLibrary(this.chips);
    return defs;
  }

  /** Names of library designs that have this one inside them. */
  usedBy(id: string): string[] {
    return this.chips
      .filter((c) => c.id !== id && c.parts.some((p) => p.type === 'chip' && p.props.def === id))
      .map((c) => c.name);
  }

  async remove(id: string): Promise<void> {
    await this.load();
    this.chips = this.chips.filter((c) => c.id !== id);
    await saveChipLibrary(this.chips);
  }

  /** A design from the library with everything nested in it. */
  closure(id: string): ChipDef[] {
    return chipClosure(id, this.chips);
  }
}

export const library = new ChipLibrary();
