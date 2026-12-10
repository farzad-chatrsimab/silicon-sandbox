<script lang="ts">
  /**
   * The Field Guide: a contents list with search, and the entry being read. Used on the
   * guide page and in the sandbox's guide window.
   */
  import {
    CATEGORIES,
    CATEGORY_NAMES,
    entriesIn,
    GUIDE,
    guideEntry,
    searchGuide,
    type GuideEntry,
  } from '../../content/guide';
  import Icon from '../components/Icon.svelte';
  import { href } from '../route';
  import GuideArticle from './GuideArticle.svelte';

  interface Props {
    /** The entry to show, or null for the front page. */
    id: string | null;
    onnavigate: (id: string | null) => void;
    ontry?: (entry: GuideEntry) => void;
    /** Shown in the sandbox (a Back button for the window's own history). */
    onback?: () => void;
  }
  let { id, onnavigate, ontry, onback }: Props = $props();

  const START_HERE = ['what-is-a-computer', 'binary', 'logic-gates', 'buses', 'fetch-execute', 'assembly'];

  let query = $state('');
  let page: HTMLElement | undefined = $state();
  let searchBox: HTMLInputElement | undefined = $state();

  const entry = $derived(id ? guideEntry(id) : undefined);
  const results = $derived(query.trim() ? searchGuide(query).slice(0, 40) : []);

  // Previous and next within the entry's own section.
  const neighbours = $derived.by(() => {
    if (!entry) return { prev: undefined, next: undefined };
    const list = entriesIn(entry.category);
    const i = list.findIndex((e) => e.id === entry.id);
    return { prev: list[i - 1], next: list[i + 1] };
  });

  // A new entry starts at its top.
  $effect(() => {
    void id;
    page?.scrollTo({ top: 0 });
  });

  function go(e: MouseEvent, to: string | null): void {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onnavigate(to);
  }

  function random(): void {
    const pool = GUIDE.filter((e) => e.id !== id);
    onnavigate(pool[Math.floor(Math.random() * pool.length)]!.id);
  }

  function searchKey(e: KeyboardEvent): void {
    if (e.key === 'Enter' && results[0]) {
      onnavigate(results[0].id);
    } else if (e.key === 'Escape' && query) {
      e.stopPropagation();
      e.preventDefault();
      query = '';
    }
  }

  /** Focus the search box (the "/" key). */
  export function focusSearch(): void {
    searchBox?.focus();
  }
</script>

{#snippet link(e: GuideEntry)}
  <a
    class="entry-link"
    class:current={e.id === id}
    aria-current={e.id === id ? 'page' : undefined}
    href={href('guide', [e.id])}
    onclick={(ev) => go(ev, e.id)}
  >
    {e.title}
  </a>
{/snippet}

<div class="guide" class:reading={!!entry}>
  <nav class="index scroll" aria-label="Field Guide contents">
    <div class="search">
      <Icon name="search" size={16} />
      <input
        bind:this={searchBox}
        bind:value={query}
        type="search"
        placeholder="Search the guide"
        aria-label="Search the Field Guide"
        onkeydown={searchKey}
      />
    </div>
    {#if query.trim()}
      <p class="count muted" aria-live="polite">
        {results.length ? `${results.length} found` : 'Nothing found. Try another word.'}
      </p>
      <ul>
        {#each results as e (e.id)}<li>{@render link(e)}</li>{/each}
      </ul>
    {:else}
      <a class="entry-link home" class:current={!id} href={href('guide')} onclick={(ev) => go(ev, null)}>
        <Icon name="book" size={16} /> Front page
      </a>
      {#each CATEGORIES as c (c)}
        <h2>{CATEGORY_NAMES[c]}</h2>
        <ul>
          {#each entriesIn(c) as e (e.id)}<li>{@render link(e)}</li>{/each}
        </ul>
      {/each}
    {/if}
  </nav>

  <div class="page scroll" bind:this={page}>
    {#if entry}
      <div class="toolbar">
        <button class="btn btn-ghost btn-sm narrow-only" onclick={() => onnavigate(null)}>
          <Icon name="back" size={16} /> Contents
        </button>
        {#if onback}
          <button class="btn btn-ghost btn-sm" onclick={onback} title="Back to the page you were reading">
            <Icon name="undo" size={16} /> Back
          </button>
        {/if}
      </div>
      {#key entry.id}
        <GuideArticle {entry} onlink={(to) => onnavigate(to)} {ontry} />
      {/key}
      <nav class="prevnext" aria-label="More in {CATEGORY_NAMES[entry.category]}">
        {#if neighbours.prev}
          <a
            class="btn btn-sm"
            href={href('guide', [neighbours.prev.id])}
            onclick={(ev) => go(ev, neighbours.prev!.id)}
          >
            ← {neighbours.prev.title}
          </a>
        {/if}
        <span class="spacer"></span>
        {#if neighbours.next}
          <a
            class="btn btn-sm"
            href={href('guide', [neighbours.next.id])}
            onclick={(ev) => go(ev, neighbours.next!.id)}
          >
            {neighbours.next.title} →
          </a>
        {/if}
      </nav>
    {:else}
      <section class="front" aria-labelledby="front-title">
        <h2 id="front-title">Welcome to the Field Guide</h2>
        <p class="lead">
          Every part, idea, instruction and tool in Silicon Sandbox has a page here. Read them in any order:
          each one links to the others, and most have a <b>Try it</b> button that drops a small working circuit
          onto your board.
        </p>
        <h3>Start here</h3>
        <ol class="start">
          {#each START_HERE as sid (sid)}
            {@const e = guideEntry(sid)}
            {#if e}
              <li>
                <a class="link" href={href('guide', [e.id])} onclick={(ev) => go(ev, e.id)}>{e.title}</a>
                <span class="muted">{e.summary}</span>
              </li>
            {/if}
          {/each}
        </ol>
        <h3>Sections</h3>
        <div class="sections">
          {#each CATEGORIES as c (c)}
            {@const list = entriesIn(c)}
            <a class="section" href={href('guide', [list[0]!.id])} onclick={(ev) => go(ev, list[0]!.id)}>
              <b>{CATEGORY_NAMES[c]}</b>
              <span class="muted">
                {list.length} pages: {list
                  .slice(0, 3)
                  .map((e) => e.title)
                  .join(', ')}…
              </span>
            </a>
          {/each}
        </div>
        <button class="btn" onclick={random}><Icon name="dice" size={16} /> Open a random page</button>
      </section>
    {/if}
  </div>
</div>

<style>
  .guide {
    display: grid;
    grid-template-columns: minmax(200px, 260px) 1fr;
    height: 100%;
    min-height: 0;
    gap: 0;
  }
  .index {
    min-height: 0;
    padding: 12px 12px 24px;
    border-right: 2px solid var(--ui-panel-hi);
    background: var(--ui-panel);
  }
  .page {
    min-height: 0;
    padding: 16px clamp(12px, 3vw, 32px) 32px;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    background: var(--ui-bg);
    border: 2px solid var(--ui-panel-hi);
    margin-bottom: 10px;
  }
  .search:focus-within {
    border-color: var(--ui-focus);
  }
  .search input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: 0;
    color: var(--ui-text);
    font: inherit;
    font-size: 18px;
    outline: none;
  }
  .count {
    margin: 0 0 6px;
    font-size: 16px;
  }
  .index h2 {
    font-size: 10px;
    color: var(--ui-accent2);
    margin: 16px 0 6px;
  }
  .index ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .entry-link {
    display: block;
    padding: 2px 6px;
    color: var(--ui-text);
    text-decoration: none;
    font-size: 17px;
    line-height: 1.3;
  }
  .entry-link:hover {
    background: var(--ui-panel-hi);
  }
  .entry-link.current {
    background: var(--ui-select);
    color: var(--ui-text);
  }
  .home {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .toolbar {
    display: flex;
    gap: 8px;
    margin-bottom: 6px;
  }
  .toolbar:empty {
    display: none;
  }
  .prevnext {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 28px;
    max-width: 720px;
  }
  .prevnext .spacer {
    flex: 1;
  }
  .front {
    max-width: 720px;
  }
  .front h2 {
    font-size: 18px;
    color: var(--ui-accent);
    margin: 0 0 10px;
  }
  .front h3 {
    font-size: 12px;
    color: var(--ui-accent);
    margin: 22px 0 8px;
  }
  .lead {
    font-size: 20px;
  }
  .start {
    padding-left: 24px;
    margin: 0;
  }
  .start li {
    margin: 0 0 8px;
    font-size: 18px;
  }
  .start .muted {
    display: block;
    font-size: 16px;
  }
  .sections {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
    gap: 10px;
    margin-bottom: 20px;
  }
  .section {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px 12px;
    background: var(--ui-panel);
    border: 2px solid var(--ui-panel-hi);
    color: var(--ui-text);
    text-decoration: none;
  }
  .section:hover,
  .section:focus-visible {
    border-color: var(--ui-accent);
  }
  .section b {
    color: var(--ui-accent);
    font-weight: normal;
    font-size: 18px;
  }
  .section .muted {
    font-size: 15px;
  }
  .link {
    color: var(--ui-info);
    text-decoration: underline;
    text-decoration-thickness: 2px;
    text-underline-offset: 3px;
  }
  .narrow-only {
    display: none;
  }
  @media (max-width: 760px) {
    .guide {
      grid-template-columns: 1fr;
    }
    .index {
      border-right: 0;
    }
    .guide.reading .index,
    .guide:not(.reading) .page {
      display: none;
    }
    .narrow-only {
      display: inline-flex;
    }
  }
</style>
