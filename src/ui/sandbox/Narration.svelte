<script lang="ts">
  /** "What's happening?": the narrator's words over the board while the machine runs. */
  import Icon from '../components/Icon.svelte';
  import { narration } from '../state/narration.svelte';
  import { settings } from '../state/settings.svelte';
  import { sim } from '../state/sim.svelte';

  /** The narrator puts labels between backticks: show those as code. */
  const pieces = (line: string) => line.split('`').map((text, i) => ({ text, code: i % 2 === 1 }));
</script>

{#if settings.data.narration && sim.running}
  <section class="narration" aria-label="What’s happening?">
    <header>
      <Icon name="talk" size={16} />
      <h2>What’s happening?</h2>
      <button
        class="btn btn-ghost btn-icon btn-sm"
        aria-label="Stop explaining"
        title="Stop explaining (W)"
        onclick={() => narration.toggle()}
      >
        <Icon name="close" size={16} />
      </button>
    </header>
    <div class="words" role="status" aria-live="polite">
      {#if narration.lines.length}
        {#each narration.lines as line, i (i)}
          <p>
            {#each pieces(line) as p, j (j)}{#if p.code}<code>{p.text}</code>{:else}{p.text}{/if}{/each}
          </p>
        {/each}
      {:else}
        <p class="muted">Watching the machine…</p>
      {/if}
    </div>
  </section>
{/if}

<style>
  .narration {
    position: absolute;
    left: 12px;
    bottom: 12px;
    width: min(540px, calc(100% - 24px));
    padding: 6px 10px 8px 12px;
    background: var(--c0);
    color: var(--ui-text);
    border: 2px solid var(--ui-accent);
    box-shadow: 4px 4px 0 0 rgb(0 0 0 / 0.5);
    z-index: 4;
  }
  header {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--ui-accent);
  }
  h2 {
    flex: 1;
    margin: 0;
    font-family: var(--font-head);
    font-size: 10px;
    line-height: 1.6;
  }
  .words p {
    margin: 4px 0 0;
    font-size: 17px;
    line-height: 1.3;
  }
  code {
    color: var(--ui-accent);
    font-family: var(--font-mono);
  }
  .muted {
    color: var(--ui-text-dim);
  }
</style>
