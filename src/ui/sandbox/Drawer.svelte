<script lang="ts">
  import { PART_DEFS, type PartCategory, type PartDef } from '../../engine';
  import { sfx } from '../../audio/sfx';
  import Icon from '../components/Icon.svelte';
  import type { BoardController } from '../board/controller.svelte';
  import { doc } from '../state/doc.svelte';
  import { partPreview } from './preview';

  interface Props {
    controller: BoardController;
    /** Called when a part was picked (narrow screens close the drawer). */
    onpick?: () => void;
  }
  let { controller: ctl, onpick }: Props = $props();

  /** Parts that only make sense inside the chip designer. */
  const HIDDEN = new Set(['pin']);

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

  const cards = $derived.by(() => {
    const list: Card[] = [];
    for (const def of Object.values(PART_DEFS) as PartDef[]) {
      if (HIDDEN.has(def.type)) continue;
      list.push({
        key: def.type,
        type: def.type,
        props: {},
        name: def.name,
        blurb: def.blurb,
        category: def.category,
        words: [def.name, def.type, def.blurb, ...(def.keywords ?? [])].join(' ').toLowerCase(),
      });
    }
    for (const chip of doc.board.chips) {
      list.push({
        key: `chip:${chip.id}`,
        type: 'chip',
        props: { def: chip.id },
        name: chip.name,
        blurb: chip.description ?? 'A custom chip.',
        category: 'custom',
        words: `${chip.name} ${chip.description ?? ''} custom chip`.toLowerCase(),
      });
    }
    return list;
  });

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
    ctl.beginPlace(card.type, card.props, undefined, true);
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
    ctl.placeAtCenter(card.type, card.props);
    onpick?.();
  }

  function searchKey(e: KeyboardEvent): void {
    if (e.key === 'Enter' && filtered.length) {
      const card = filtered[0]!;
      ctl.placeAtCenter(card.type, card.props);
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
      aria-label="Find a part"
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
                        chips: doc.board.chips,
                        box: 44,
                      }}
                    ></canvas>
                  </span>
                  <span class="name">{card.name}</span>
                </button>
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
