<script lang="ts">
  /**
   * The challenges page: optional puzzles, each with its own score to beat. Nothing here
   * unlocks anything: they're just for fun.
   */
  import { CHALLENGES, KIND_NAMES, scoreText, type ChallengeKind } from '../../content/challenges';
  import Icon from '../components/Icon.svelte';
  import PixelPicture from '../components/PixelPicture.svelte';
  import DiscoveryList from './DiscoveryList.svelte';
  import { href } from '../route';
  import { challenges } from '../state/challenge.svelte';

  interface Props {
    /** A challenge to point out (from #/challenges/id). */
    focus?: string | null;
  }
  let { focus = null }: Props = $props();

  const KINDS: (ChallengeKind | 'all')[] = ['all', 'logic', 'hardware', 'programming'];
  let kind = $state<ChallengeKind | 'all'>('all');
  const shown = $derived(kind === 'all' ? CHALLENGES : CHALLENGES.filter((c) => c.kind === kind));

  const date = (iso: string) =>
    new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  $effect(() => {
    if (focus === 'discoveries') document.getElementById('discoveries')?.scrollIntoView({ block: 'start' });
    else if (focus) document.getElementById(`challenge-${focus}`)?.scrollIntoView({ block: 'center' });
  });
</script>

<p class="intro">
  Puzzles with a goal, an automatic checker and a score to beat. Every score counts something to keep small:
  parts, gates, instructions or clock ticks. Try them in any order, or not at all. Solved
  <b>{challenges.solved}</b> of {CHALLENGES.length}.
</p>

<div class="kinds" role="group" aria-label="Show challenges about">
  {#each KINDS as k (k)}
    <button class="btn btn-sm" aria-pressed={kind === k} onclick={() => (kind = k)}>
      {k === 'all' ? 'All' : KIND_NAMES[k]}
    </button>
  {/each}
</div>

<ul class="grid">
  {#each shown as c (c.id)}
    {@const best = challenges.bests[c.id]}
    {@const playing = challenges.activeId === c.id}
    <li class="card panel" id="challenge-{c.id}" class:focus={focus === c.id} class:solved={!!best}>
      <div class="top">
        <span class="muted small">{KIND_NAMES[c.kind]}</span>
        <span class="stars" aria-label="Difficulty {c.difficulty} of 3">
          {'★'.repeat(c.difficulty)}<span class="dim">{'★'.repeat(3 - c.difficulty)}</span>
        </span>
      </div>
      <h2>
        {#if best}<Icon name="trophy" size={16} />{/if}
        {c.title}
      </h2>
      <p>{c.goal}</p>
      {#if c.picture}<PixelPicture rows={c.picture} label="The target" scale={4} />{/if}
      <p class="status small">
        {#if best}
          Your best: <b>{scoreText(c, best.score)}</b>
          <span class="muted">({date(best.at)})</span>
          {#if best.score <= c.par}<span class="badge par">
              {best.score < c.par ? 'Under par!' : 'Par'}
            </span>{/if}
        {:else}
          <span class="muted">Not solved yet.</span>
        {/if}
        <span class="muted">Par {c.par}.</span>
      </p>
      <div class="foot">
        {#if playing}
          <a class="btn btn-primary btn-sm" href={href('sandbox')}><Icon name="play" size={16} /> Carry on</a>
          <a class="btn btn-sm" href={href('sandbox', [], { challenge: c.id })}>Start over</a>
        {:else}
          <a class="btn btn-primary btn-sm" href={href('sandbox', [], { challenge: c.id })}>
            <Icon name="play" size={16} />
            {best ? 'Play again' : 'Start'}
          </a>
        {/if}
      </div>
    </li>
  {/each}
</ul>

<DiscoveryList />

<style>
  .intro {
    margin: 0 0 16px;
    max-width: 70ch;
  }
  .kinds {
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
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 16px;
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 14px;
  }
  .card.solved {
    border-color: var(--ui-ok);
  }
  .card.focus {
    outline: 2px solid var(--ui-focus);
    outline-offset: 2px;
  }
  .top {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .stars {
    color: var(--ui-accent);
    letter-spacing: 2px;
  }
  .stars .dim {
    color: var(--ui-border);
  }
  h2 {
    margin: 0;
    font-family: var(--font-head);
    font-size: 16px;
    color: var(--ui-accent);
    display: flex;
    align-items: center;
    gap: 6px;
  }
  p {
    margin: 0;
  }
  .small {
    font-size: 15px;
  }
  .status {
    margin-top: auto;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 8px;
    align-items: center;
  }
  .par {
    color: var(--ui-accent);
  }
  .foot {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
  }
</style>
