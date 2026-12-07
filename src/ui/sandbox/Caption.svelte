<script lang="ts">
  import { caption, type CpuView } from '../../engine';
  import Icon from '../components/Icon.svelte';
  import { doc } from '../state/doc.svelte';
  import { sim } from '../state/sim.svelte';

  let hidden = $state(false);

  // Closed captions stay closed while stepping, and come back after the next run.
  $effect(() => {
    void sim.frames;
    if (sim.running) hidden = false;
  });

  const lines = $derived.by(() => {
    if (!sim.stepped || sim.running) return [];
    const out: { id: string; name: string; where: string; text: string; halted: boolean }[] = [];
    for (const [id, v] of Object.entries(sim.views)) {
      if (v.kind !== 'cpu') continue;
      const cpu = v as CpuView;
      const c = caption(cpu, sim.microcode(id));
      if (!c) continue;
      const part = doc.board.parts.find((p) => p.id === id);
      out.push({ id, name: part?.label || 'CPU', where: c.where, text: c.text, halted: cpu.halted });
    }
    return out;
  });
</script>

{#if lines.length && !hidden}
  <div class="caption" role="status" aria-live="polite">
    <button
      class="close btn btn-ghost btn-icon btn-sm"
      aria-label="Hide the explanation"
      onclick={() => (hidden = true)}
    >
      <Icon name="close" size={16} />
    </button>
    {#each lines as l (l.id)}
      <p class="where">
        {#if lines.length > 1}<b>{l.name}</b> ·{/if}
        {l.where}
        {#if l.halted}<span class="halt">halted</span>{/if}
      </p>
      <p class="text">{l.text}</p>
    {/each}
    <p class="keys muted">
      <kbd>S</kbd> step · <kbd>M</kbd> micro-step · <kbd>B</kbd> back · <kbd>R</kbd> run
    </p>
  </div>
{/if}

<style>
  .caption {
    position: absolute;
    left: 12px;
    bottom: 12px;
    max-width: min(520px, calc(100% - 200px));
    min-width: 240px;
    padding: 8px 32px 8px 12px;
    background: var(--c0);
    color: var(--ui-text);
    border: 2px solid var(--ui-accent);
    box-shadow: 4px 4px 0 0 rgb(0 0 0 / 0.5);
    z-index: 4;
  }
  .close {
    position: absolute;
    top: 2px;
    right: 2px;
  }
  p {
    margin: 0;
  }
  .where {
    font-family: var(--font-head);
    font-size: 10px;
    line-height: 1.6;
    color: var(--ui-accent);
    margin-bottom: 4px;
  }
  .text {
    font-size: 18px;
    line-height: 1.2;
  }
  .text + .where {
    margin-top: 8px;
  }
  .halt {
    margin-left: 6px;
    color: var(--ui-danger);
  }
  .keys {
    margin-top: 6px;
    font-size: 14px;
  }
  @media (max-width: 700px) {
    .caption {
      left: 6px;
      right: 6px;
      bottom: 6px;
      max-width: none;
      min-width: 0;
    }
  }
</style>
