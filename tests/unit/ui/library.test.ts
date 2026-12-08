import { describe, expect, it } from 'vitest';
import type { ChipDef } from '../../../src/engine';
import { library } from '../../../src/ui/state/library.svelte';
import { loadChipLibrary, saveChipLibrary } from '../../../src/ui/state/persist';
import { nestedChips } from './chipHelpers';

// Node has no IndexedDB, so storage falls back to memory: the same code paths run.
describe('My chips', () => {
  it('saves a design with every design nested inside it', async () => {
    await library.load();
    const { board, inner, outer } = nestedChips();
    await library.save(outer.def.id, board.chips);
    expect(library.chips.map((c) => c.name).sort()).toEqual(['HA', 'Outer']);
    expect(library.closure(outer.def.id).map((c) => c.name)).toEqual(['Outer', 'HA']);
    expect(library.usedBy(inner.def.id)).toEqual(['Outer']);
    expect(library.same(board.chips.find((c) => c.id === outer.def.id)!)).toBe(true);

    // Saving again replaces the old copies instead of adding more.
    await library.save(outer.def.id, board.chips);
    expect(library.chips).toHaveLength(2);

    // It went to storage, and comes back out checked.
    const stored = await loadChipLibrary();
    expect(stored.map((c) => c.id).sort()).toEqual(library.chips.map((c) => c.id).sort());

    await library.remove(outer.def.id);
    expect(library.chips.map((c) => c.name)).toEqual(['HA']);
    expect(library.usedBy(inner.def.id)).toEqual([]);
    await library.remove(inner.def.id);
    expect(await loadChipLibrary()).toEqual([]);
  });

  it('drops broken designs when loading', async () => {
    const fine: ChipDef = {
      id: 'chip-fine',
      name: 'Fine',
      color: 3,
      icon: [],
      w: 4,
      h: 3,
      pins: [],
      parts: [],
      wires: [],
    };
    await saveChipLibrary([{ id: 'not an id!' } as unknown as ChipDef, fine]);
    expect((await loadChipLibrary()).map((c) => c.name)).toEqual(['Fine']);
    await saveChipLibrary([]);
  });
});
