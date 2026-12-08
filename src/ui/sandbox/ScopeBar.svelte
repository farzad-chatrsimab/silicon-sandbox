<script lang="ts">
  import { sfx } from '../../audio/sfx';
  import Icon from '../components/Icon.svelte';
  import { doc } from '../state/doc.svelte';
  import { zoom } from '../state/zoom.svelte';

  /** Where we are: Board › My chip › CPU › ALU. Shown whenever we are below the board. */
  const crumbs = $derived(zoom.crumbs);

  const hint = $derived.by(() => {
    const lens = zoom.lens;
    if (lens) {
      if (!lens.part) return 'Nothing runs this copy, so there is nothing live to show.';
      if (lens.kind === 'cpu') return 'The inside of the CPU. Click the ALU to see its gates.';
      if (lens.kind === 'alu') return 'The ALU as logic gates: watch a carry ripple from bit to bit.';
      return 'Every byte of memory. Click a cell to change it.';
    }
    const top = doc.scope[doc.scope.length - 1];
    if (!top) return '';
    return top.instance
      ? 'Inside a chip. Changes here change every copy of it.'
      : 'This design has no copy on the board, so nothing runs here.';
  });

  function go(depth: number): void {
    zoom.to(depth);
    sfx.play('undo');
  }

  function back(): void {
    if (zoom.back()) sfx.play('undo');
  }
</script>

<nav class="scopebar" aria-label="Zoom level">
  <button class="btn btn-sm" onclick={back} title="Back out one level (Esc)">
    <Icon name="back" size={16} /> Back
  </button>
  <ol>
    {#each crumbs as c, i (c.depth)}
      <li>
        {#if i < crumbs.length - 1}
          <button class="crumb" onclick={() => go(c.depth)}>{c.name}</button>
          <span class="sep" aria-hidden="true">›</span>
        {:else}
          <span class="here" aria-current="location">{c.name}</span>
        {/if}
      </li>
    {/each}
  </ol>
  {#if hint}<span class="hint muted">{hint}</span>{/if}
</nav>

<style>
  .scopebar {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 8px;
    min-height: 36px;
    background: var(--c0);
    border-bottom: 2px solid var(--ui-accent);
    overflow: hidden;
  }
  ol {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    list-style: none;
    margin: 0;
    padding: 0;
    min-width: 0;
  }
  li {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .crumb {
    background: none;
    border: 0;
    padding: 2px 4px;
    color: var(--ui-text-dim);
    font-family: var(--font-body);
    font-size: 17px;
    cursor: pointer;
    text-decoration: underline dotted;
  }
  .crumb:hover,
  .crumb:focus-visible {
    color: var(--ui-text);
  }
  .sep {
    color: var(--ui-text-dim);
  }
  .here {
    color: var(--ui-accent);
    font-family: var(--font-head);
    font-size: 10px;
    text-transform: uppercase;
    padding: 2px 4px;
  }
  .hint {
    margin-left: auto;
    font-size: 15px;
    text-align: right;
  }
  @media (max-width: 720px) {
    .hint {
      display: none;
    }
  }
</style>
