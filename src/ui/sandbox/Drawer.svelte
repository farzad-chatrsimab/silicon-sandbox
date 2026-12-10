<script lang="ts">
  import { onMount } from 'svelte';
  import { PART_DEFS, type ChipDef, type PartCategory, type PartDef } from '../../engine';
  import { sfx } from '../../audio/sfx';
  import Icon from '../components/Icon.svelte';
  import type { BoardController } from '../board/controller.svelte';
  import { chipClosure } from '../state/chips';
  import { doc } from '../state/doc.svelte';
  import { library } from '../state/library.svelte';
  import { toast } from '../state/toast.svelte';
  import { partPreview } from './preview';

  interface Props {
    controller: BoardController;
    /** Called when a part was picked (narrow screens close the drawer). */
    onpick?: () => void;
  }
  let { controller: ctl, onpick }: Props = $props();

  /** Parts that only make sense inside a chip's design. */
  const CHIP_ONLY = new Set(['pin']);

  const SECTIONS: { id: PartCategory; title: string; hint: string }[] = [
    { id: 'core', title: 'The computer', hint: 'CPU, clock, power and memory' },
    { id: 'io', title: 'Input & output', hint: 'Lights, screens, keys and sound' },
    { id: 'logic', title: 'Logic', hint: 'Gates, switches and lamps' },
    { id: 'blocks', title: 'Building blocks', hint: 'Flip-flops, counters, adders' },
    { id: 'tools', title: 'Wiring', hint: 'Junctions for branching wires' },
    { id: 'custom', title: 'My chips', hint: 'Chips you designed' },
  ];

  interface Card {
    key: string;
    type: string;
    props: Record<string, string | number | boolean>;
    name: string;
    blurb: string;
    category: PartCategory;
    words: string;
    /** The chip designs a custom chip needs (itself and every chip inside it). */
    chips?: ChipDef[];
    /** A custom chip saved in My chips. */
    saved?: boolean;
  }

  let query = $state('');
  let open = $state<Record<string, boolean>>({
    core: true,
    io: true,
    logic: true,
    blocks: true,
    tools: true,
    custom: true,
  });

  onMount(() => {
    void library.load();
  });

  /** The built-in parts never change. */
  const builtIn: Card[] = [];
  for (const def of Object.values(PART_DEFS) as PartDef[]) {
    builtIn.push({
      key: def.type,
      type: def.type,
      props: {},
      name: def.name,
      blurb: def.blurb,
      category: def.category,
      words: [def.name, def.type, def.blurb, ...(def.keywords ?? [])].join(' ').toLowerCase(),
    });
  }

  function chipCard(chip: ChipDef, chips: ChipDef[], saved: boolean): Card {
    return {
      key: `chip:${chip.id}`,
      type: 'chip',
      props: { def: chip.id },
      name: chip.name,
      blurb: chip.description || 'A chip you designed.',
      category: 'custom',
      words: `${chip.name} ${chip.description ?? ''} custom chip my chips`.toLowerCase(),
      chips,
      saved,
    };
  }

  /** Chip designs on this board, then the ones saved in My chips (the board's copy wins). */
  const chipCards = $derived.by(() => {
    void doc.version;
    const board = doc.board.chips;
    // Inside a chip, a chip that has it inside would contain itself.
    const inside = new Set(doc.scope.map((s) => s.chip));
    const fits = (closure: ChipDef[]) => !closure.some((d) => inside.has(d.id));
    const list: Card[] = [];
    for (const chip of board) {
      const closure = chipClosure(chip.id, board);
      if (fits(closure)) list.push(chipCard(chip, closure, !!library.get(chip.id)));
    }
    for (const chip of library.chips) {
      if (board.some((c) => c.id === chip.id)) continue;
      const closure = library.closure(chip.id);
      if (fits(closure)) list.push(chipCard(chip, closure, true));
    }
    return list;
  });

  const cards = $derived([
    ...builtIn.filter((c) => !CHIP_ONLY.has(c.type) || doc.scope.length > 0),
    ...chipCards,
  ]);

  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return cards;
    const terms = q.split(/\s+/);
    return cards.filter((c) => terms.every((t) => c.words.includes(t)));
  });

  const sections = $derived(
    SECTIONS.map((s) => ({ ...s, cards: filtered.filter((c) => c.category === s.id) })).filter(
      (s) => s.cards.length,
    ),
  );

  let dragging: { id: number; el: HTMLElement } | null = null;

  function down(e: PointerEvent, card: Card): void {
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    dragging = { id: e.pointerId, el };
    ctl.beginPlace(card.type, card.props, undefined, true, card.chips);
    sfx.play('select');
    onpick?.();
  }

  function move(e: PointerEvent): void {
    if (dragging?.id === e.pointerId) ctl.placeMove(e);
  }

  function up(e: PointerEvent): void {
    if (dragging?.id !== e.pointerId) return;
    dragging = null;
    ctl.placeUp(e);
  }

  function click(e: MouseEvent, card: Card): void {
    // Keyboard activation (Enter/Space) has no pointer: place it in the middle of the view.
    if (e.detail !== 0) return;
    ctl.cancel();
    ctl.placeAtCenter(card.type, card.props, undefined, card.chips);
    onpick?.();
  }

  /** Take a design out of My chips (boards that use it keep their own copy). */
  async function forget(card: Card): Promise<void> {
    const id = String(card.props.def);
    const users = library.usedBy(id);
    if (users.length) {
      toast(
        `“${card.name}” is inside ${users.map((u) => `“${u}”`).join(', ')} in My chips. Remove that first.`,
        'warn',
      );
      return;
    }
    const keep = library.closure(id);
    await library.remove(id);
    sfx.play('remove');
    toast(`Removed “${card.name}” from My chips.`, 'info', 6000, {
      label: 'Undo',
      run: () => void library.save(id, keep),
    });
  }

  /** How well a card's name matches the search: lower is better. */
  function rank(c: Card, q: string): number {
    const name = c.name.toLowerCase();
    if (name === q) return 0;
    if (name.startsWith(q)) return 1;
    if (q.split(/\s+/).every((t) => name.includes(t))) return 2;
    // Only its description or category mention the words.
    return 3;
  }

  function searchKey(e: KeyboardEvent): void {
    if (e.key === 'Enter' && filtered.length) {
      // The best match, not just the first in the list ("input switch" is the Input Switch,
      // not the Switch Bank in the Input & output section).
      const q = query.trim().toLowerCase();
      const card = filtered.reduce((a, b) => (rank(b, q) < rank(a, q) ? b : a));
      ctl.placeAtCenter(card.type, card.props, undefined, card.chips);
      onpick?.();
    } else if (e.key === 'Escape') {
      query = '';
    }
  }
</script>

<aside class="drawer" aria-label="Parts drawer">
  <div class="search">
    <Icon name="search" size={16} />
    <input
      type="search"
      placeholder="Find a part…"
      aria-label="Find a part (Enter puts the best match on the board)"
      bind:value={query}
      onkeydown={searchKey}
    />
  </div>
  <div class="list scroll">
    {#each sections as section (section.id)}
      <section>
        <button
          class="head"
          aria-expanded={open[section.id] || !!query}
          onclick={() => (open[section.id] = !open[section.id])}
          title={section.hint}
        >
          <Icon name={open[section.id] || query ? 'chevronDown' : 'chevronRight'} size={16} />
          <span>{section.title}</span>
          <span class="count">{section.cards.length}</span>
        </button>
        {#if open[section.id] || query}
          <ul>
            {#each section.cards as card (card.key)}
              <li>
                <button
                  class="card"
                  title={card.blurb}
                  aria-label="{card.name}: {card.blurb}"
                  onpointerdown={(e) => down(e, card)}
                  onpointermove={move}
                  onpointerup={up}
                  onpointercancel={() => (dragging = null)}
                  onclick={(e) => click(e, card)}
                >
                  <span class="pic">
                    <canvas
                      use:partPreview={{
                        type: card.type,
                        props: card.props,
                        chips: card.chips,
                        box: 44,
                      }}
                    ></canvas>
                  </span>
                  <span class="name">{card.name}</span>
                </button>
                {#if card.saved}
                  <button
                    class="forget"
                    title="Remove from My chips"
                    aria-label="Remove {card.name} from My chips"
                    onclick={() => void forget(card)}
                  >
                    <Icon name="close" size={16} />
                  </button>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {:else}
      <p class="none muted">No part matches “{query}”.</p>
    {/each}
  </div>
  <p class="foot muted">Drag a part onto the board, or click it and then click the board.</p>
</aside>

<style>
  .drawer {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--ui-panel);
    border-right: 2px solid var(--c0);
  }
  .search {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px;
    border-bottom: 2px solid var(--c0);
    color: var(--ui-text-dim);
  }
  .search input {
    flex: 1;
    min-width: 0;
    font-size: 19px;
  }
  .list {
    flex: 1;
    min-height: 0;
    padding: 4px 6px 12px;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 8px 4px 6px;
    background: none;
    border: 0;
    color: var(--ui-accent);
    font-family: var(--font-head);
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    cursor: pointer;
    text-align: left;
  }
  .head .count {
    margin-left: auto;
    color: var(--ui-text-dim);
    font-family: var(--font-mono);
    font-size: 16px;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 6px;
  }
  li {
    position: relative;
  }
  .forget {
    position: absolute;
    top: 2px;
    right: 2px;
    display: grid;
    padding: 1px;
    background: var(--c0);
    border: 0;
    color: var(--ui-text-dim);
    cursor: pointer;
    opacity: 0;
  }
  li:hover .forget,
  .forget:focus-visible {
    opacity: 1;
  }
  @media (hover: none) {
    .forget {
      opacity: 1;
    }
  }
  .forget:hover {
    color: var(--ui-danger);
  }
  .card {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    width: 100%;
    min-height: 84px;
    padding: 6px 4px;
    background: var(--c0);
    border: 2px solid var(--ui-panel-hi);
    color: var(--ui-text);
    cursor: grab;
    touch-action: none;
    user-select: none;
    font-family: var(--font-body);
  }
  .card:hover,
  .card:focus-visible {
    border-color: var(--ui-accent);
    background: var(--ui-panel-hi);
  }
  .card:active {
    cursor: grabbing;
  }
  .pic {
    flex: 1;
    display: grid;
    place-items: center;
    pointer-events: none;
  }
  .name {
    font-size: 15px;
    line-height: 1.05;
    text-align: center;
    pointer-events: none;
  }
  .none {
    padding: 12px 6px;
  }
  .foot {
    margin: 0;
    padding: 6px 10px 8px;
    font-size: 14px;
    border-top: 2px solid var(--c0);
  }
</style>
