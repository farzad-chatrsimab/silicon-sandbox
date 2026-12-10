<script lang="ts">
  /**
   * The strip under the top bar while a challenge is on: what to do, Check, and the
   * result (with every test the checker ran). Rules, hints and restarting live in a window.
   */
  import { sfx } from '../../audio/sfx';
  import { KIND_NAMES, scoreText } from '../../content/challenges';
  import { guideEntry } from '../../content/guide';
  import Icon from '../components/Icon.svelte';
  import Modal from '../components/Modal.svelte';
  import PixelPicture from '../components/PixelPicture.svelte';
  import Rich from '../guide/Rich.svelte';
  import { href } from '../route';
  import { challenges } from '../state/challenge.svelte';
  import { doc } from '../state/doc.svelte';
  import { fieldGuide } from '../state/fieldGuide.svelte';

  interface Props {
    /** Put the challenge's starting board back. */
    onrestart: () => void;
    /** Open the board that set the personal best. */
    onloadbest: () => void;
  }
  let { onrestart, onloadbest }: Props = $props();

  const c = $derived(challenges.active);
  const best = $derived(c ? challenges.bests[c.id] : undefined);
  const result = $derived(challenges.result);
  let rulesOpen = $state(false);
  let hintsShown = $state(0);
  /** The board's version when the shown result was checked: editing it hides the result. */
  let checkedAt = $state(-1);

  $effect(() => {
    if (challenges.result && doc.version !== checkedAt) challenges.dismiss();
  });

  // A new challenge starts with its hints hidden again.
  $effect(() => {
    void c?.id;
    hintsShown = 0;
  });

  async function check(): Promise<void> {
    sfx.play('click');
    checkedAt = doc.version;
    const r = await challenges.check(doc.board);
    if (r) sfx.play(r.ok ? 'jingle' : 'error');
  }

  function openGuide(id: string): void {
    rulesOpen = false;
    fieldGuide.open(id);
  }
</script>

{#if c}
  <section class="bar" aria-label="Challenge: {c.title}">
    <Icon name="trophy" size={24} />
    <div class="what">
      <b>{c.title}</b>
      <span class="goal">{c.goal}</span>
    </div>
    <span class="score muted" title="Lower is better">
      {#if best}Best {best.score} ·
      {/if}Par {c.par}
    </span>
    <button class="btn btn-sm" onclick={() => (rulesOpen = true)}>
      <Icon name="info" size={16} /><span class="wide-only">Rules &amp; hints</span>
    </button>
    <button
      class="btn btn-sm btn-primary"
      onclick={check}
      disabled={challenges.checking}
      aria-busy={challenges.checking}
    >
      <Icon name="check" size={16} />
      {challenges.checking ? 'Checking…' : 'Check'}
    </button>
    <button
      class="btn btn-sm btn-ghost btn-icon"
      aria-label="Leave the challenge (your board stays as it is)"
      title="Leave the challenge (your board stays as it is)"
      onclick={() => challenges.leave()}
    >
      <Icon name="close" size={16} />
    </button>

    {#if result}
      <div class="result" class:ok={result.ok} role="region" aria-label="Check result">
        <header>
          <Icon name={result.ok ? 'star' : 'warning'} size={24} />
          <h3 aria-live="polite">{result.ok ? 'Solved!' : 'Not yet'}</h3>
          <button
            class="btn btn-ghost btn-icon btn-sm"
            aria-label="Close the result"
            onclick={() => challenges.dismiss()}
          >
            <Icon name="close" size={16} />
          </button>
        </header>
        <p>{result.message}</p>
        {#if result.ok && result.score !== undefined}
          <p class="verdict">
            Score: <b>{scoreText(c, result.score)}</b>.
            {#if result.newBest && result.previous !== undefined}
              New personal best (it was {result.previous})!
            {:else if result.newBest}
              Your first solve!
            {:else if result.previous !== undefined}
              Your best is {result.previous}.
            {/if}
            {#if result.score < c.par}
              <span class="par">Under par ({c.par}): brilliant.</span>
            {:else if result.score === c.par}
              <span class="par">Right on par.</span>
            {:else}
              Par is {c.par}: can you get there?
            {/if}
          </p>
        {/if}
        {#if result.lines?.length}
          <ul class="lines">
            {#each result.lines as line, i (i)}
              <li class:bad={!line.ok}>
                <Icon name={line.ok ? 'check' : 'close'} size={16} />
                <span>{line.text}</span>
              </li>
            {/each}
          </ul>
        {/if}
        {#if result.pictures?.length}
          <div class="pics">
            {#each result.pictures as pic (pic.label)}<PixelPicture
                rows={pic.rows}
                label={pic.label}
                scale={5}
              />{/each}
          </div>
        {/if}
        {#if result.ok}
          <p class="foot">
            <a class="btn btn-sm" href={href('challenges')}>
              <Icon name="trophy" size={16} /> All challenges
            </a>
          </p>
        {/if}
      </div>
    {/if}
  </section>

  <Modal open={rulesOpen} title={c.title} onclose={() => (rulesOpen = false)}>
    <div class="rules">
      <p class="tags muted">
        {KIND_NAMES[c.kind]} · {'★'.repeat(c.difficulty)}{'☆'.repeat(3 - c.difficulty)}
      </p>
      <p class="lead">{c.goal}</p>
      <Rich text={c.rules} onlink={openGuide} />
      {#if c.picture}
        <PixelPicture rows={c.picture} label="The picture to draw" />
      {/if}
      <div class="box">
        <h3>Score</h3>
        <p>
          Counts {c.score.what}: lower is better.
          {#if c.pass !== undefined}Solved at <b>{c.pass}</b> or fewer; par{:else}Par{/if} is <b>{c.par}</b>.
          {#if best}Your best is <b>{best.score}</b>.{:else}Not solved yet.{/if}
        </p>
      </div>
      <div class="box">
        <h3>Hints</h3>
        {#if hintsShown}
          <ol>
            {#each c.hints.slice(0, hintsShown) as hint (hint)}<li>{hint}</li>{/each}
          </ol>
        {/if}
        {#if hintsShown < c.hints.length}
          <button class="btn btn-sm" onclick={() => hintsShown++}>
            <Icon name="bulb" size={16} />
            {hintsShown ? 'Another hint' : 'Show a hint'} ({hintsShown + 1} of {c.hints.length})
          </button>
        {/if}
      </div>
      {#if c.related.length}
        <p class="read">
          Read up:
          {#each c.related as id, i (id)}{i ? ', ' : ''}<a
              href={href('guide', [id])}
              onclick={(e) => (e.preventDefault(), openGuide(id))}
            >
              {guideEntry(id)?.title ?? id}
            </a>{/each}
        </p>
      {/if}
      <div class="actions">
        <button class="btn" onclick={() => ((rulesOpen = false), onrestart())}>
          <Icon name="reset" size={16} /> Start over
        </button>
        {#if best?.board}
          <button class="btn" onclick={() => ((rulesOpen = false), onloadbest())}>
            <Icon name="open" size={16} /> Open my best
          </button>
        {/if}
        <button class="btn btn-ghost" onclick={() => ((rulesOpen = false), challenges.leave())}>
          Leave challenge
        </button>
      </div>
    </div>
  </Modal>
{/if}

<style>
  .bar {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 10px 6px 12px;
    background: var(--ui-panel-hi);
    border-bottom: 2px solid var(--c0);
    color: var(--ui-accent);
    z-index: 6;
  }
  .what {
    flex: 1;
    min-width: 0;
    display: flex;
    gap: 10px;
    align-items: baseline;
    color: var(--ui-text);
  }
  .what b {
    color: var(--ui-accent);
    white-space: nowrap;
  }
  .goal {
    font-size: 16px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .score {
    font-size: 15px;
    white-space: nowrap;
  }
  .result {
    position: absolute;
    top: calc(100% + 6px);
    right: 10px;
    width: min(460px, calc(100vw - 20px));
    max-height: min(70vh, 560px);
    overflow-y: auto;
    padding: 10px 14px 12px;
    background: var(--ui-panel);
    color: var(--ui-text);
    border: 2px solid var(--ui-warn);
    box-shadow: 4px 4px 0 0 rgb(0 0 0 / 0.5);
  }
  .result.ok {
    border-color: var(--ui-ok);
  }
  .result header {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--ui-warn);
  }
  .result.ok header {
    color: var(--ui-ok);
  }
  .result h3 {
    flex: 1;
    margin: 0;
    font-family: var(--font-head);
    font-size: 16px;
  }
  .result p {
    margin: 8px 0 0;
  }
  .verdict .par {
    color: var(--ui-accent);
  }
  .lines {
    list-style: none;
    margin: 10px 0 0;
    padding: 0;
    display: grid;
    gap: 2px;
    font-size: 15px;
  }
  .lines li {
    display: flex;
    gap: 6px;
    align-items: flex-start;
    color: var(--ui-text);
  }
  .lines li :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--ui-ok);
  }
  .lines li.bad :global(svg) {
    color: var(--ui-danger);
  }
  .pics {
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
    margin-top: 10px;
  }
  .foot {
    display: flex;
    justify-content: flex-end;
  }
  .rules {
    display: grid;
    gap: 12px;
    max-width: 62ch;
  }
  .rules p {
    margin: 0;
  }
  .tags {
    font-size: 15px;
  }
  .lead {
    font-size: 18px;
    color: var(--ui-accent);
  }
  .box {
    border: 2px solid var(--ui-border);
    padding: 8px 12px 10px;
    display: grid;
    gap: 8px;
  }
  .box h3 {
    margin: 0;
    font-family: var(--font-head);
    font-size: 14px;
    color: var(--ui-accent2);
  }
  .box ol {
    margin: 0;
    padding-left: 22px;
    display: grid;
    gap: 6px;
  }
  .box button {
    justify-self: start;
  }
  .read a {
    color: var(--ui-info);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  @media (max-width: 700px) {
    .goal,
    .score,
    .wide-only {
      display: none;
    }
  }
</style>
