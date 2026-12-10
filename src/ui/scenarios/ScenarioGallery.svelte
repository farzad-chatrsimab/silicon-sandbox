<script lang="ts">
  /**
   * The starter scenario gallery: prebuilt boards to open and remix, in no particular
   * order. Each card shows the real board, what it is, and ideas for what to try.
   */
  import { SCENARIOS, type ScenarioTag } from '../../content/scenarios';
  import BoardThumb from '../components/BoardThumb.svelte';
  import Icon from '../components/Icon.svelte';
  import { href } from '../route';

  const TAGS: { id: ScenarioTag | 'all'; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'computer', label: 'Computers' },
    { id: 'logic', label: 'Logic gates' },
    { id: 'memory', label: 'Memory' },
    { id: 'io', label: 'Input & output' },
    { id: 'broken', label: 'Broken on purpose' },
    { id: 'chips', label: 'Custom chips' },
  ];

  let tag = $state<ScenarioTag | 'all'>('all');
  const shown = $derived(
    tag === 'all' ? SCENARIOS : SCENARIOS.filter((s) => s.tags.includes(tag as ScenarioTag)),
  );
  // Building a board is cheap, but only do it once per scenario.
  const boards = new Map(SCENARIOS.map((s) => [s.id, s.build()]));
</script>

<p class="intro">
  Every scenario is an ordinary board: open one, run it, break it, change it. Your own board is kept, and the
  toast after opening one takes you back.
</p>

<div class="tags" role="group" aria-label="Show scenarios about">
  {#each TAGS as t (t.id)}
    <button class="btn btn-sm" aria-pressed={tag === t.id} onclick={() => (tag = t.id)}>{t.label}</button>
  {/each}
</div>

<ul class="grid">
  {#each shown as s (s.id)}
    <li class="card panel">
      <a class="pic" href={href('sandbox', [], { scenario: s.id })} tabindex="-1" aria-hidden="true">
        <BoardThumb board={boards.get(s.id)!} label="The {s.title} board" />
      </a>
      <div class="body">
        <h2>{s.title}</h2>
        <p>{s.summary}</p>
        <details>
          <summary>Things to try</summary>
          <ul class="ideas">
            {#each s.tryThese as idea (idea)}<li>{idea}</li>{/each}
          </ul>
        </details>
        <div class="foot">
          <span class="muted small">
            {s.tags.map((t) => TAGS.find((x) => x.id === t)?.label).join(' · ')}
          </span>
          <a class="btn btn-primary btn-sm" href={href('sandbox', [], { scenario: s.id })}>
            <Icon name="play" size={16} /> Open
          </a>
        </div>
      </div>
    </li>
  {/each}
</ul>

<style>
  .intro {
    margin: 0 0 16px;
    max-width: 70ch;
  }
  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 16px;
  }
  .grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
    gap: 16px;
  }
  .card {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .pic {
    display: block;
    border-bottom: var(--px) solid var(--ui-panel-hi);
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    flex: 1;
  }
  h2 {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--ui-accent);
  }
  p {
    margin: 0;
  }
  summary {
    cursor: pointer;
    color: var(--ui-info);
  }
  .ideas {
    margin: 6px 0 0;
    padding-left: 18px;
  }
  .foot {
    margin-top: auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .small {
    font-size: 15px;
  }
</style>
