<script lang="ts">
  /**
   * Discoveries collected so far, on the Challenges page. Ones not found yet show a hint
   * instead of their name: they unlock nothing, they're only there to be stumbled on.
   */
  import { DISCOVERIES, GROUP_NAMES, type DiscoveryGroup } from '../../content/discoveries';
  import Icon from '../components/Icon.svelte';
  import { href } from '../route';
  import { discoveries } from '../state/discoveries.svelte';
  import { settings } from '../state/settings.svelte';

  const GROUPS = Object.keys(GROUP_NAMES) as DiscoveryGroup[];
  const date = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
</script>

<section class="discoveries" id="discoveries" aria-labelledby="discoveries-title">
  <h2 id="discoveries-title">
    <Icon name="star" size={16} /> Discoveries
    <span class="count">{discoveries.count} of {discoveries.total} found</span>
  </h2>
  <p class="intro">
    Badges for things you stumble on while you build, run and break computers. They don’t unlock anything:
    they’re just for fun.
    {#if !settings.data.discoveries}
      Pop-ups are switched off in <a href={href('settings')}>Settings</a>, but they still collect here.
    {/if}
  </p>
  {#each GROUPS as g (g)}
    <h3>{GROUP_NAMES[g]}</h3>
    <ul class="discs">
      {#each DISCOVERIES.filter((d) => d.group === g) as d (d.id)}
        {@const at = discoveries.found[d.id]}
        <li class="disc" class:found={at !== undefined}>
          <span class="icon" aria-hidden="true">
            {#if at !== undefined}<Icon name={d.icon} size={24} />{:else}?{/if}
          </span>
          <div class="text">
            {#if at !== undefined}
              <b>{d.title}</b>
              <p>{d.text}</p>
              <p class="meta">
                Found {date(at)}{#if d.guide}
                  · <a href={href('guide', [d.guide])}>Read up</a>{/if}
              </p>
            {:else}
              <b class="unknown"><span class="sr-only">Not found yet. </span>???</b>
              <p class="hint">Hint: {d.hint}</p>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/each}
</section>

<style>
  .discoveries {
    margin-top: 32px;
  }
  h2 {
    margin: 0 0 8px;
    font-family: var(--font-head);
    font-size: 16px;
    color: var(--ui-accent);
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }
  .count {
    font-family: var(--font-body);
    font-size: 17px;
    color: var(--ui-text-dim);
  }
  .intro {
    margin: 0 0 8px;
    max-width: 70ch;
  }
  h3 {
    margin: 16px 0 8px;
    font-family: var(--font-head);
    font-size: 11px;
    color: var(--ui-text-dim);
  }
  .discs {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 10px;
  }
  .disc {
    display: flex;
    gap: 10px;
    padding: 8px 10px;
    border: 2px dashed var(--ui-border);
    color: var(--ui-text-dim);
  }
  .disc.found {
    border: 2px solid var(--ui-accent);
    background: var(--ui-panel);
    color: var(--ui-text);
  }
  .icon {
    flex: none;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    font-family: var(--font-head);
    font-size: 14px;
    background: var(--ui-border);
    color: var(--c0);
  }
  .found .icon {
    background: var(--ui-accent);
    box-shadow: inset -3px -3px 0 0 rgb(0 0 0 / 0.25);
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  b {
    color: var(--ui-accent);
  }
  .unknown {
    color: var(--ui-text-dim);
    letter-spacing: 2px;
  }
  p {
    margin: 0;
    font-size: 16px;
    line-height: 1.25;
  }
  .meta {
    font-size: 15px;
    color: var(--ui-text-dim);
  }
</style>
